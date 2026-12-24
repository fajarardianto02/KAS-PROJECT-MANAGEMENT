import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import {
  AhspComponent,
  AhspItem,
  BackupVolumeItem,
  BoqItem,
  PriceDatabaseItem,
  RabItem,
  WorkCategory,
} from '../../types';
import {
  exportToCsv,
  formatNumberID,
  formatPercentID,
  formatRupiah,
} from '../../utils/format';
import { CategorySelect } from '../CategorySelect';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';
import { ImportRabModal } from './ImportRabModal';
import { PriceDatabaseModal } from './PriceDatabaseModal';

function calcAhspUnitPrice(item: AhspItem): number {
  const subtotal = item.komponen.reduce((sum, k) => sum + k.koefisien * k.hargaSatuan, 0);
  return Math.round(subtotal * (1 + item.overheadPct / 100));
}

interface RabViewProps {
  items: RabItem[];
  ahspItems: AhspItem[];
  categories: WorkCategory[];
  onAddCategory: (name: string) => WorkCategory | null;
  priceDatabase: PriceDatabaseItem[];
  priceDbSource: string | null;
  onImportPriceDb: (items: PriceDatabaseItem[], mode: 'replace' | 'append', fileName: string) => void;
  onAddPriceDbItem: (item: PriceDatabaseItem) => void;
  onUpdatePriceDbItem: (id: string, patch: Partial<PriceDatabaseItem>) => void;
  onDeletePriceDbItem: (id: string) => void;
  onClearPriceDb: () => void;
  onAddItem: (item: RabItem) => void;
  onUpdateItem: (id: string, patch: Partial<RabItem>) => void;
  onDeleteItem: (id: string) => void;
  onImportItems: (items: RabItem[], mode: 'replace' | 'append', fileName: string) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

export function RabView({
  items,
  ahspItems,
  categories,
  onAddCategory,
  priceDatabase,
  priceDbSource,
  onImportPriceDb,
  onAddPriceDbItem,
  onUpdatePriceDbItem,
  onDeletePriceDbItem,
  onClearPriceDb,
  onAddItem,
  onUpdateItem,
  onDeleteItem,
  onImportItems,
  onNotify,
}: RabViewProps) {
  const [category, setCategory] = useState<'ALL' | WorkCategory>('ALL');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [dbModalOpen, setDbModalOpen] = useState(false);
  const [importRabOpen, setImportRabOpen] = useState(false);
  const [editing, setEditing] = useState<RabItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RabItem | null>(null);

  const [dbPickerOpen, setDbPickerOpen] = useState(false);
  const [dbSearch, setDbSearch] = useState('');
  const dbSearchInputRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    kode: '',
    uraian: '',
    kategori: 'Struktur' as WorkCategory,
    satuan: 'm³',
    volume: '1',
    harga: '',
    catatan: '',
    databaseRefKode: '',
    ahspRefId: '',
  });

  useEffect(() => {
    if (dbPickerOpen) {
      const timer = window.setTimeout(() => dbSearchInputRef.current?.focus(), 40);
      return () => window.clearTimeout(timer);
    }
  }, [dbPickerOpen]);

  const grandTotal = useMemo(() => items.reduce((sum, i) => sum + i.volume * i.hargaSatuan, 0), [items]);

  const filtered = items.filter((i) => {
    const matchCat = category === 'ALL' || i.kategori === category;
    const q = search.trim().toLowerCase();
    return matchCat && (!q || i.uraian.toLowerCase().includes(q) || i.kode.toLowerCase().includes(q));
  });

  const filteredTotal = filtered.reduce((s, i) => s + i.volume * i.hargaSatuan, 0);

  const dbMatches = useMemo(() => {
    const q = dbSearch.trim().toLowerCase();
    if (!q) return priceDatabase;
    return priceDatabase.filter(
      (d) =>
        d.kode.toLowerCase().includes(q) ||
        String(d.nomor).includes(q) ||
        d.uraian.toLowerCase().includes(q) ||
        d.satuan.toLowerCase().includes(q),
    );
  }, [priceDatabase, dbSearch]);

  const selectedDbItem = useMemo(
    () => (form.databaseRefKode ? priceDatabase.find((d) => d.kode === form.databaseRefKode) : undefined),
    [form.databaseRefKode, priceDatabase],
  );

  const ahspPriceMap = useMemo(() => {
    const map = new Map<string, { item: AhspItem; price: number }>();
    for (const a of ahspItems) {
      map.set(a.id, { item: a, price: calcAhspUnitPrice(a) });
    }
    return map;
  }, [ahspItems]);

  const numericPrice = Number(form.harga.replace(/\D/g, '')) || 0;
  const numericVolume = Number(form.volume) || 0;
  const liveTotal = numericVolume * numericPrice;

  const openAdd = () => {
    setEditing(null);
    setDbPickerOpen(false);
    setDbSearch('');
    setForm({
      kode: `ITM-${items.length + 1}`,
      uraian: '',
      kategori: 'Struktur',
      satuan: 'm³',
      volume: '1',
      harga: '100000',
      catatan: '',
      databaseRefKode: '',
      ahspRefId: '',
    });
    setModalOpen(true);
  };

  const openEdit = (item: RabItem) => {
    setEditing(item);
    setDbPickerOpen(false);
    setDbSearch('');
    setForm({
      kode: item.kode,
      uraian: item.uraian,
      kategori: item.kategori,
      satuan: item.satuan,
      volume: String(item.volume),
      harga: String(item.hargaSatuan),
      catatan: item.catatan ?? '',
      databaseRefKode: item.databaseRefKode ?? '',
      ahspRefId: item.ahspRefId ?? '',
    });
    setModalOpen(true);
  };

  const handleSelectDbItem = (dbItem: PriceDatabaseItem) => {
    setForm((prev) => ({
      ...prev,
      kode: dbItem.kode,
      uraian: dbItem.uraian,
      satuan: dbItem.satuan || prev.satuan,
      harga: String(Math.round(dbItem.hargaSatuan)),
      kategori: dbItem.kategori ?? prev.kategori,
      databaseRefKode: dbItem.kode,
      ahspRefId: '',
    }));
    setDbPickerOpen(false);
    setDbSearch('');
  };

  const handleSelectAhsp = (ahspId: string) => {
    if (!ahspId) {
      setForm((prev) => ({ ...prev, ahspRefId: '' }));
      return;
    }
    const found = ahspPriceMap.get(ahspId);
    if (!found) return;
    setForm((prev) => ({
      ...prev,
      ahspRefId: ahspId,
      databaseRefKode: '',
      harga: String(found.price),
      satuan: found.item.satuan || prev.satuan,
    }));
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!form.uraian.trim()) return;
    const payload = {
      kode: form.kode.trim() || `ITM-${items.length + 1}`,
      uraian: form.uraian.trim(),
      kategori: form.kategori,
      satuan: form.satuan.trim() || 'ls',
      volume: Number(form.volume) || 0,
      hargaSatuan: Number(form.harga.replace(/\D/g, '')) || 0,
      catatan: form.catatan.trim() || undefined,
      databaseRefKode: form.databaseRefKode || undefined,
      ahspRefId: form.ahspRefId || undefined,
    };
    if (editing) {
      onUpdateItem(editing.id, payload);
      onNotify(`Item RAB "${payload.uraian}" diperbarui.`);
    } else {
      onAddItem({ id: `RAB-${Date.now()}`, ...payload });
      onNotify(`Item RAB "${payload.uraian}" ditambahkan.`);
    }
    setModalOpen(false);
  };

  const handleExport = () => {
    exportToCsv(
      'RAB-CV-Kurnia-Agung-Sentosa.csv',
      ['Kode', 'Uraian', 'Kategori', 'Volume', 'Satuan', 'Harga Satuan', 'Jumlah Harga', 'Bobot (%)'],
      filtered.map((i) => {
        const jml = i.volume * i.hargaSatuan;
        return [i.kode, i.uraian, i.kategori, i.volume, i.satuan, i.hargaSatuan, jml, grandTotal > 0 ? ((jml / grandTotal) * 100).toFixed(2) : '0'];
      }),
    );
    onNotify('Berkas CSV RAB berhasil diunduh.');
  };

  return (
    <div className="space-y-5 kas-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">Rencana Anggaran Biaya (RAB)</h1>
          <p className="text-sm text-slate-400 mt-1">Tambah, edit, atau hapus item pekerjaan dengan bobot otomatis serta database harga kontrak Excel.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setImportRabOpen(true)}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-sky-500/40 bg-sky-500/10 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 hover:border-sky-400/70 transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Impor RAB Excel
          </button>
          <button
            type="button"
            onClick={() => setDbModalOpen(true)}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 hover:border-emerald-400/70 transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Database Harga ({priceDatabase.length})
          </button>
          <button type="button" onClick={handleExport} className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-sky-400/60 cursor-pointer">
            <Download className="w-3.5 h-3.5" /> Unduh CSV
          </button>
          <button type="button" onClick={openAdd} className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer">
            <Plus className="w-4 h-4" /> Tambah Item
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        <div className="kas-card rounded-xl p-4 col-span-2 sm:col-span-1">
          <div className="text-[11px] text-slate-400">Total RAB Kontrak</div>
          <div className="font-mono text-[15px] font-bold text-amber-400 tabular-nums mt-1">{formatRupiah(grandTotal)}</div>
        </div>
        {categories.map((c) => {
          const sum = items.filter((i) => i.kategori === c).reduce((s, i) => s + i.volume * i.hargaSatuan, 0);
          return (
            <div key={c} className="kas-card rounded-xl p-4">
              <div className="text-[11px] text-slate-400 truncate" title={c}>{c}</div>
              <div className="font-mono text-[14px] font-bold text-white tabular-nums mt-1">{formatRupiah(sum)}</div>
              <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">{formatPercentID(grandTotal > 0 ? (sum / grandTotal) * 100 : 0, 1)} bobot</div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 py-2.5 rounded-xl bg-[#081322] border border-[#1B2F4A] text-xs">
        <div className="flex items-center gap-2.5 text-slate-300 min-w-0">
          <Database className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="truncate">
            {priceDatabase.length > 0 ? (
              <>
                Database Excel aktif: <span className="font-mono font-semibold text-white">{priceDatabase.length}</span> item
                {priceDbSource && (
                  <span className="text-slate-400"> — sumber: <span className="text-slate-200">{priceDbSource}</span></span>
                )}
              </>
            ) : (
              <span className="text-amber-300">Belum ada item di database harga Excel. Impor file .xlsx / .xls / .csv untuk pengisian otomatis.</span>
            )}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setDbModalOpen(true)}
          className="text-[11.5px] font-semibold text-amber-400 hover:text-amber-300 shrink-0 self-start sm:self-auto cursor-pointer"
        >
          Impor / Kelola Excel &rarr;
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari kode atau uraian pekerjaan..." className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]" />
        </div>
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#081322] border border-[#1B2F4A]">
          {(['ALL', ...categories] as const).map((c) => (
            <button key={c} type="button" onClick={() => setCategory(c)} className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${category === c ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'}`}>
              {c === 'ALL' ? 'Semua' : c}
            </button>
          ))}
        </div>
      </div>

      <div className="kas-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[820px]">
            <thead>
              <tr className="bg-[#081424] border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                <th className="py-3 px-4 w-24">Kode</th>
                <th className="py-3 px-4">Uraian Pekerjaan</th>
                <th className="py-3 px-4">Kategori</th>
                <th className="py-3 px-4 text-right">Volume</th>
                <th className="py-3 px-4">Satuan</th>
                <th className="py-3 px-4 text-right">Harga Satuan</th>
                <th className="py-3 px-4 text-right">Jumlah Harga</th>
                <th className="py-3 px-4 text-right">Bobot</th>
                <th className="py-3 px-4 text-right w-24">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152842] text-[12.5px]">
              {filtered.map((item) => {
                const total = item.volume * item.hargaSatuan;
                const bobot = grandTotal > 0 ? (total / grandTotal) * 100 : 0;
                const linkedAhsp = item.ahspRefId ? ahspPriceMap.get(item.ahspRefId)?.item : undefined;
                return (
                  <tr key={item.id} className="hover:bg-[#102038] transition-colors">
                    <td className="py-3 px-4 font-mono text-amber-400 whitespace-nowrap">{item.kode}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-white">{item.uraian}</div>
                      {(item.catatan || item.databaseRefKode || linkedAhsp) && (
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-400 mt-0.5">
                          {item.catatan && <span>{item.catatan}</span>}
                          {item.databaseRefKode && (
                            <span className="inline-flex items-center gap-1 text-emerald-400/90 font-mono">
                              <FileSpreadsheet className="w-3 h-3" /> Excel: {item.databaseRefKode}
                            </span>
                          )}
                          {linkedAhsp && (
                            <span className="inline-flex items-center gap-1 text-amber-400/90 font-mono">
                              <Wrench className="w-3 h-3" /> AHSP: {linkedAhsp.kode}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-300">{item.kategori}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">{formatNumberID(item.volume, 2)}</td>
                    <td className="py-3 px-4 text-slate-400">{item.satuan}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">{formatRupiah(item.hargaSatuan)}</td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-white">{formatRupiah(total)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-sky-400">{formatPercentID(bobot, 2)}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button type="button" onClick={() => openEdit(item)} className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer" aria-label={`Edit ${item.kode}`}><Pencil className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => setDeleteTarget(item)} className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer" aria-label={`Hapus ${item.kode}`}><Trash2 className="w-3.5 h-3.5" /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-[#081424] border-t border-[#243E61] text-[13px] font-semibold">
                <td colSpan={6} className="py-3.5 px-4 text-right text-slate-300">Total ({category === 'ALL' ? 'Seluruh Item' : category})</td>
                <td className="py-3.5 px-4 text-right font-mono text-amber-400 tabular-nums">{formatRupiah(filteredTotal)}</td>
                <td className="py-3.5 px-4 text-right font-mono text-sky-400 tabular-nums">{formatPercentID(grandTotal > 0 ? (filteredTotal / grandTotal) * 100 : 0, 1)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => {
          setDbPickerOpen(false);
          setModalOpen(false);
        }}
        title={editing ? 'Edit Item Pekerjaan' : 'Tambah Item Pekerjaan Baru'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {/* Box: Pilih dari Daftar Harga Kontrak (Excel) */}
          <div className="rounded-xl border border-[#1B314E] bg-[#071324] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-white">
                Pilih dari Daftar Harga Kontrak (Excel)
              </label>
              <button
                type="button"
                onClick={() => setDbModalOpen(true)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
              >
                <FileSpreadsheet className="w-3 h-3" /> Kelola / Impor Excel
              </button>
            </div>

            <button
              type="button"
              onClick={() => setDbPickerOpen((prev) => !prev)}
              className="w-full h-10 px-3.5 rounded-lg bg-[#081526] border border-[#E8A317] text-left flex items-center justify-between gap-2 text-[13px] font-semibold text-amber-400 hover:bg-[#0D1E35] transition-colors cursor-pointer"
            >
              <span className="truncate">
                {selectedDbItem
                  ? `${selectedDbItem.kode} — ${selectedDbItem.uraian}`
                  : form.databaseRefKode
                    ? `Terhubung: ${form.databaseRefKode}`
                    : '-- Cari / Pilih Item Harga Kontrak --'}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {form.databaseRefKode && (
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      setForm((prev) => ({ ...prev, databaseRefKode: '' }));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.stopPropagation();
                        setForm((prev) => ({ ...prev, databaseRefKode: '' }));
                      }
                    }}
                    className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-[#1A3150]"
                    aria-label="Lepas tautan database"
                  >
                    <X className="w-3.5 h-3.5" />
                  </span>
                )}
                <ChevronDown
                  className={`w-4 h-4 text-amber-400 transition-transform ${dbPickerOpen ? 'rotate-180' : ''}`}
                />
              </div>
            </button>

            {dbPickerOpen && (
              <div className="rounded-lg border border-[#1E3656] bg-[#061120] p-2.5 space-y-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    ref={dbSearchInputRef}
                    type="text"
                    value={dbSearch}
                    onChange={(e) => setDbSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.stopPropagation();
                        if (dbMatches[0]) {
                          handleSelectDbItem(dbMatches[0]);
                        }
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        setDbPickerOpen(false);
                      }
                    }}
                    placeholder="Find: kode, nomor, atau uraian pekerjaan..."
                    className="w-full h-9 pl-9 pr-8 rounded-lg bg-[#081526] border border-[#244166] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                  />
                  {dbSearch && (
                    <button
                      type="button"
                      onClick={() => setDbSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                      aria-label="Bersihkan pencarian"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="text-[11.5px] text-slate-400 px-1">
                  {dbMatches.length} item ditemukan — tampil {Math.min(60, dbMatches.length)} teratas, ketik untuk mempersempit
                </div>

                <div className="max-h-60 overflow-y-auto divide-y divide-[#10223A] pr-1">
                  {dbMatches.slice(0, 60).map((d) => {
                    const isActive = form.databaseRefKode === d.kode;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => handleSelectDbItem(d)}
                        className={`w-full text-left px-2 py-2.5 rounded-md transition-colors cursor-pointer ${
                          isActive ? 'bg-[#122B4A]' : 'hover:bg-[#0D1E35]'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <span className="font-mono text-[12px] font-semibold text-amber-400 shrink-0 pt-0.5 min-w-[72px]">
                            {d.kode}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] text-white leading-snug">
                              No. {d.nomor} — {d.uraian}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1">
                              <span className="font-mono text-[12px] font-semibold text-emerald-400 tabular-nums">
                                {formatRupiah(d.hargaSatuan)}
                              </span>
                              <span className="text-[11px] text-slate-400">
                                · {d.satuan}
                              </span>
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}

                  {dbMatches.length === 0 && (
                    <div className="py-6 text-center space-y-2">
                      <p className="text-xs text-slate-400">
                        {priceDatabase.length === 0
                          ? 'Database harga kontrak masih kosong.'
                          : `Tidak ada item yang cocok dengan "${dbSearch}".`}
                      </p>
                      {priceDatabase.length === 0 && (
                        <button
                          type="button"
                          onClick={() => setDbModalOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" /> Impor File Excel
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            <p className="text-[11.5px] text-slate-400 leading-relaxed">
              Memilih item mengisi Kode, Uraian, Satuan, dan Harga Satuan secara otomatis sesuai database Excel. Volume tetap diisi sesuai kondisi RAB proyek dan tidak mengubah item RAB lain.
            </p>
          </div>

          {/* Kode Item & Kategori */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Kode Item</label>
              <input
                type="text"
                value={form.kode}
                onChange={(e) => setForm({ ...form, kode: e.target.value })}
                placeholder="ITM-30"
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <CategorySelect
              label="Kategori"
              value={form.kategori}
              categories={categories}
              onChange={(next) => setForm({ ...form, kategori: next })}
              onAddCategory={onAddCategory}
            />
          </div>

          {/* Uraian Pekerjaan */}
          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Uraian Pekerjaan</label>
            <input
              required
              type="text"
              value={form.uraian}
              onChange={(e) => setForm({ ...form, uraian: e.target.value })}
              placeholder="Contoh: Pekerjaan Cor Kolom Beton K-350"
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>

          {/* Box: Link ke Analisa Harga Satuan (AHSP) */}
          <div className="rounded-xl border border-[#1B314E] bg-[#071324] p-3.5 space-y-2.5">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-white">
              <Wrench className="w-3.5 h-3.5 text-amber-400" />
              Link ke Analisa Harga Satuan (AHSP)
            </label>
            <select
              value={form.ahspRefId}
              onChange={(e) => handleSelectAhsp(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#081526] border border-[#244166] text-[13px] font-semibold text-amber-400 focus:outline-none focus:border-[#E8A317]"
            >
              <option value="" className="bg-[#081526] text-amber-300">
                -- Tanpa Referensi AHSP (Harga Manual) --
              </option>
              {ahspItems.map((a) => {
                const price = calcAhspUnitPrice(a);
                return (
                  <option key={a.id} value={a.id} className="bg-[#081526] text-white">
                    {a.kode} — {a.namaPekerjaan} ({formatRupiah(price)} / {a.satuan})
                  </option>
                );
              })}
            </select>
            <p className="text-[11.5px] text-slate-400 leading-relaxed">
              Memilih AHSP akan otomatis menyesuaikan harga satuan dan satuan volume dari data analisa.
            </p>
          </div>

          {/* Volume, Satuan, Harga Satuan (Rp) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Volume</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={form.volume}
                onChange={(e) => setForm({ ...form, volume: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono tabular-nums text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Satuan</label>
              <input
                type="text"
                value={form.satuan}
                onChange={(e) => setForm({ ...form, satuan: e.target.value })}
                placeholder="m³"
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Harga Satuan (Rp)</label>
              <input
                required
                type="text"
                value={form.harga}
                onChange={(e) => setForm({ ...form, harga: e.target.value })}
                placeholder="100000"
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono tabular-nums text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
          </div>

          {/* Summary Bar: Total Harga */}
          <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-[#071324] border border-[#1B314E]">
            <span className="text-[13px] text-slate-300">Total Harga:</span>
            <span className="font-mono text-[15px] font-bold text-emerald-400 tabular-nums">
              {formatRupiah(liveTotal)}
            </span>
          </div>

          <div className="flex justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setDbPickerOpen(false);
                setModalOpen(false);
              }}
              className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-[#13253E] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04] cursor-pointer"
            >
              Simpan Item
            </button>
          </div>
        </form>
      </Modal>

      <ImportRabModal
        open={importRabOpen}
        onClose={() => setImportRabOpen(false)}
        existingCount={items.length}
        categories={categories}
        onImportItems={onImportItems}
        onNotify={onNotify}
      />

      <PriceDatabaseModal
        open={dbModalOpen}
        onClose={() => setDbModalOpen(false)}
        items={priceDatabase}
        categories={categories}
        onAddCategory={onAddCategory}
        lastImportFile={priceDbSource}
        onImportItems={onImportPriceDb}
        onAddItem={onAddPriceDbItem}
        onUpdateItem={onUpdatePriceDbItem}
        onDeleteItem={onDeletePriceDbItem}
        onClearAll={onClearPriceDb}
        onNotify={onNotify}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget?.uraian ?? ''}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteItem(deleteTarget.id);
            onNotify(`Item RAB "${deleteTarget.kode}" dihapus.`, 'warning');
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}

interface BoqViewProps {
  items: BoqItem[];
  categories: WorkCategory[];
  onAddCategory: (name: string) => WorkCategory | null;
  onAddItem: (item: BoqItem) => void;
  onUpdateItem: (id: string, patch: Partial<BoqItem>) => void;
  onDeleteItem: (id: string) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

export function BoqView({ items, categories, onAddCategory, onAddItem, onUpdateItem, onDeleteItem, onNotify }: BoqViewProps) {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BoqItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BoqItem | null>(null);

  const [form, setForm] = useState({
    kode: '',
    uraian: '',
    kategori: 'Struktur' as WorkCategory,
    satuan: 'm³',
    volumeKontrak: '1',
    volumeTerpasang: '0',
    hargaSatuan: '',
    spesifikasi: '',
  });

  const filtered = items.filter(
    (i) => !search.trim() || i.uraian.toLowerCase().includes(search.toLowerCase()) || i.kode.toLowerCase().includes(search.toLowerCase()),
  );

  const totalKontrak = items.reduce((s, i) => s + i.volumeKontrak * i.hargaSatuan, 0);
  const totalTerpasang = items.reduce((s, i) => s + i.volumeTerpasang * i.hargaSatuan, 0);

  const openAdd = () => {
    setEditing(null);
    setForm({ kode: '', uraian: '', kategori: 'Struktur', satuan: 'm³', volumeKontrak: '1', volumeTerpasang: '0', hargaSatuan: '', spesifikasi: '' });
    setModalOpen(true);
  };

  const openEdit = (item: BoqItem) => {
    setEditing(item);
    setForm({
      kode: item.kode,
      uraian: item.uraian,
      kategori: item.kategori,
      satuan: item.satuan,
      volumeKontrak: String(item.volumeKontrak),
      volumeTerpasang: String(item.volumeTerpasang),
      hargaSatuan: String(item.hargaSatuan),
      spesifikasi: item.spesifikasi,
    });
    setModalOpen(true);
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!form.uraian.trim()) return;
    const payload = {
      kode: form.kode.trim() || `BQ.${String(items.length + 1).padStart(2, '0')}`,
      uraian: form.uraian.trim(),
      kategori: form.kategori,
      satuan: form.satuan.trim() || 'ls',
      volumeKontrak: Number(form.volumeKontrak) || 0,
      volumeTerpasang: Number(form.volumeTerpasang) || 0,
      hargaSatuan: Number(form.hargaSatuan.replace(/\D/g, '')) || 0,
      spesifikasi: form.spesifikasi.trim() || '-',
    };
    if (editing) {
      onUpdateItem(editing.id, payload);
      onNotify(`Item BOQ "${payload.kode}" diperbarui.`);
    } else {
      onAddItem({ id: `BOQ-${Date.now()}`, ...payload });
      onNotify(`Item BOQ "${payload.kode}" ditambahkan.`);
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-5 kas-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">Bill of Quantities (BOQ)</h1>
          <p className="text-sm text-slate-400 mt-1">Pemantauan volume kontrak dibanding volume terpasang di lapangan.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div className="kas-card rounded-lg px-3.5 py-2">
            <span className="text-slate-400">Terpasang: </span>
            <span className="font-mono font-bold text-emerald-400 tabular-nums">{formatRupiah(totalTerpasang)}</span>
          </div>
          <div className="kas-card rounded-lg px-3.5 py-2">
            <span className="text-slate-400">Capaian: </span>
            <span className="font-mono font-bold text-cyan-400 tabular-nums">{formatPercentID(totalKontrak > 0 ? (totalTerpasang / totalKontrak) * 100 : 0, 1)}</span>
          </div>
          <button type="button" onClick={openAdd} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer">
            <Plus className="w-4 h-4" /> Tambah BOQ
          </button>
        </div>
      </div>

      <div className="relative w-full sm:w-80">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari item BOQ..." className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]" />
      </div>

      <div className="kas-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[820px]">
            <thead>
              <tr className="bg-[#081424] border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                <th className="py-3 px-4 w-20">Kode</th>
                <th className="py-3 px-4">Uraian &amp; Spesifikasi</th>
                <th className="py-3 px-4 text-right">Vol. Kontrak</th>
                <th className="py-3 px-4 text-right">Vol. Terpasang</th>
                <th className="py-3 px-4">Satuan</th>
                <th className="py-3 px-4 text-right">Nilai Terpasang</th>
                <th className="py-3 px-4 text-right">Progres</th>
                <th className="py-3 px-4 text-right w-24">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152842] text-[12.5px]">
              {filtered.map((item) => {
                const pct = item.volumeKontrak > 0 ? Math.min(100, (item.volumeTerpasang / item.volumeKontrak) * 100) : 0;
                return (
                  <tr key={item.id} className="hover:bg-[#102038] transition-colors">
                    <td className="py-3 px-4 font-mono text-amber-400">{item.kode}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-white">{item.uraian}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{item.spesifikasi}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">{formatNumberID(item.volumeKontrak, 2)}</td>
                    <td className="py-3 px-4 text-right">
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={item.volumeKontrak}
                        value={item.volumeTerpasang}
                        onChange={(e) => {
                          const next = Math.min(item.volumeKontrak, Math.max(0, Number(e.target.value) || 0));
                          onUpdateItem(item.id, { volumeTerpasang: next });
                          onNotify(`Volume ${item.kode} diperbarui.`);
                        }}
                        className="w-24 h-8 px-2 rounded-md bg-[#081322] border border-[#1E3552] text-right font-mono text-xs text-white focus:outline-none focus:border-[#E8831A]"
                      />
                    </td>
                    <td className="py-3 px-4 text-slate-400">{item.satuan}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-400">{formatRupiah(item.volumeTerpasang * item.hargaSatuan)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-cyan-400">{formatPercentID(pct, 1)}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button type="button" onClick={() => openEdit(item)} className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer" aria-label={`Edit ${item.kode}`}><Pencil className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => setDeleteTarget(item)} className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer" aria-label={`Hapus ${item.kode}`}><Trash2 className="w-3.5 h-3.5" /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Item BOQ' : 'Tambah Item BOQ'}>
        <form onSubmit={handleSave} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Kode</label>
              <input type="text" value={form.kode} onChange={(e) => setForm({ ...form, kode: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white" />
            </div>
            <CategorySelect
              label="Kategori"
              value={form.kategori}
              categories={categories}
              onChange={(next) => setForm({ ...form, kategori: next })}
              onAddCategory={onAddCategory}
              labelClassName="text-xs text-slate-300"
              selectClassName="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white focus:outline-none focus:border-[#E8831A]"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Uraian Item</label>
            <input required type="text" value={form.uraian} onChange={(e) => setForm({ ...form, uraian: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Vol. Kontrak</label>
              <input type="number" step="0.01" min={0} value={form.volumeKontrak} onChange={(e) => setForm({ ...form, volumeKontrak: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white" />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Vol. Terpasang</label>
              <input type="number" step="0.01" min={0} value={form.volumeTerpasang} onChange={(e) => setForm({ ...form, volumeTerpasang: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white" />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Satuan</label>
              <input type="text" value={form.satuan} onChange={(e) => setForm({ ...form, satuan: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Harga Satuan (Rp)</label>
              <input required type="text" value={form.hargaSatuan} onChange={(e) => setForm({ ...form, hargaSatuan: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white" />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Spesifikasi Teknis</label>
              <input type="text" value={form.spesifikasi} onChange={(e) => setForm({ ...form, spesifikasi: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer">Simpan BOQ</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget?.uraian ?? ''}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteItem(deleteTarget.id);
            onNotify(`Item BOQ "${deleteTarget.kode}" dihapus.`, 'warning');
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}

interface AhspViewProps {
  items: AhspItem[];
  categories: WorkCategory[];
  onAddCategory: (name: string) => WorkCategory | null;
  onAddItem: (item: AhspItem) => void;
  onUpdateItem: (id: string, patch: Partial<AhspItem>) => void;
  onDeleteItem: (id: string) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

export function AhspView({ items, categories, onAddCategory, onAddItem, onUpdateItem, onDeleteItem, onNotify }: AhspViewProps) {
  const [expandedId, setExpandedId] = useState<string>(items[0]?.id ?? '');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AhspItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AhspItem | null>(null);

  const [form, setForm] = useState<{
    kode: string;
    namaPekerjaan: string;
    kategori: WorkCategory;
    satuan: string;
    overheadPct: string;
    komponen: AhspComponent[];
  }>({
    kode: '',
    namaPekerjaan: '',
    kategori: 'Struktur',
    satuan: 'm³',
    overheadPct: '10',
    komponen: [],
  });

  const openAdd = () => {
    setEditing(null);
    setForm({
      kode: `AHSP-${String(items.length + 1).padStart(2, '0')}`,
      namaPekerjaan: '',
      kategori: 'Struktur',
      satuan: 'm³',
      overheadPct: '10',
      komponen: [
        { id: `c-${Date.now()}`, jenis: 'Bahan', uraian: 'Material Utama', satuan: 'unit', koefisien: 1, hargaSatuan: 100000 },
      ],
    });
    setModalOpen(true);
  };

  const openEdit = (item: AhspItem) => {
    setEditing(item);
    setForm({
      kode: item.kode,
      namaPekerjaan: item.namaPekerjaan,
      kategori: item.kategori,
      satuan: item.satuan,
      overheadPct: String(item.overheadPct),
      komponen: item.komponen.map((k) => ({ ...k })),
    });
    setModalOpen(true);
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!form.namaPekerjaan.trim()) return;
    const payload = {
      kode: form.kode.trim() || `AHSP-${items.length + 1}`,
      namaPekerjaan: form.namaPekerjaan.trim(),
      kategori: form.kategori,
      satuan: form.satuan.trim() || 'ls',
      overheadPct: Number(form.overheadPct) || 0,
      komponen: form.komponen.filter((k) => k.uraian.trim() !== ''),
    };
    if (editing) {
      onUpdateItem(editing.id, payload);
      onNotify(`Analisa harga "${payload.kode}" diperbarui.`);
    } else {
      const id = `AHSP-${Date.now()}`;
      onAddItem({ id, ...payload });
      setExpandedId(id);
      onNotify(`Analisa harga "${payload.kode}" ditambahkan.`);
    }
    setModalOpen(false);
  };

  const updateComp = (idx: number, patch: Partial<AhspComponent>) => {
    setForm((prev) => ({
      ...prev,
      komponen: prev.komponen.map((c, i) => (i === idx ? { ...c, ...patch } : c)),
    }));
  };

  return (
    <div className="space-y-5 kas-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">Analisa Harga Satuan Pekerjaan (AHSP)</h1>
          <p className="text-sm text-slate-400 mt-1">Tambah, edit, atau hapus koefisien tenaga kerja, bahan, dan peralatan termasuk overhead.</p>
        </div>
        <button type="button" onClick={openAdd} className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer self-start sm:self-auto">
          <Plus className="w-4 h-4" /> Tambah AHSP
        </button>
      </div>

      <div className="space-y-3">
        {items.map((item) => {
          const isOpen = expandedId === item.id;
          const subtotal = item.komponen.reduce((s, k) => s + k.koefisien * k.hargaSatuan, 0);
          const overhead = subtotal * (item.overheadPct / 100);
          const total = subtotal + overhead;

          return (
            <div key={item.id} className="kas-card rounded-xl overflow-hidden">
              <div className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-[#102038] transition-colors">
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? '' : item.id)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                >
                  {isOpen ? <ChevronDown className="w-4 h-4 text-amber-400 shrink-0" /> : <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />}
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-amber-400">{item.kode} · {item.kategori}</div>
                    <div className="text-[14px] font-semibold text-white truncate">{item.namaPekerjaan}</div>
                  </div>
                </button>
                <div className="flex items-center gap-4 shrink-0">
                  <div className="text-right">
                    <div className="font-mono text-[14.5px] font-bold text-emerald-400 tabular-nums">{formatRupiah(total)}</div>
                    <div className="text-[11px] text-slate-400">per {item.satuan}</div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => openEdit(item)} className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer" aria-label={`Edit ${item.kode}`}><Pencil className="w-3.5 h-3.5" /></button>
                    <button type="button" onClick={() => setDeleteTarget(item)} className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer" aria-label={`Hapus ${item.kode}`}><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
              </div>

              {isOpen && (
                <div className="border-t border-[#1B2F4A] overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[600px] text-[12.5px]">
                    <thead>
                      <tr className="bg-[#081424] text-[11px] text-slate-400 border-b border-[#162942]">
                        <th className="py-2.5 px-5">Jenis</th>
                        <th className="py-2.5 px-4">Uraian Komponen</th>
                        <th className="py-2.5 px-4">Satuan</th>
                        <th className="py-2.5 px-4 text-right">Koefisien</th>
                        <th className="py-2.5 px-4 text-right">Harga Satuan</th>
                        <th className="py-2.5 px-5 text-right">Jumlah</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#152842]">
                      {item.komponen.map((k) => (
                        <tr key={k.id}>
                          <td className="py-2.5 px-5 text-sky-400 font-medium">{k.jenis}</td>
                          <td className="py-2.5 px-4 text-slate-100">{k.uraian}</td>
                          <td className="py-2.5 px-4 text-slate-400">{k.satuan}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-200">{formatNumberID(k.koefisien, 3)}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-200">{formatRupiah(k.hargaSatuan)}</td>
                          <td className="py-2.5 px-5 text-right font-mono tabular-nums text-white">{formatRupiah(k.koefisien * k.hargaSatuan)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-[#081424] border-t border-[#1B2F4A] text-[12px]">
                      <tr>
                        <td colSpan={5} className="py-2 px-5 text-right text-slate-400">Jumlah Harga Dasar</td>
                        <td className="py-2 px-5 text-right font-mono tabular-nums text-slate-200">{formatRupiah(subtotal)}</td>
                      </tr>
                      <tr>
                        <td colSpan={5} className="py-2 px-5 text-right text-slate-400">Overhead &amp; Profit ({item.overheadPct}%)</td>
                        <td className="py-2 px-5 text-right font-mono tabular-nums text-slate-200">{formatRupiah(overhead)}</td>
                      </tr>
                      <tr className="font-semibold text-[13px]">
                        <td colSpan={5} className="py-2.5 px-5 text-right text-white">Harga Satuan Pekerjaan (per {item.satuan})</td>
                        <td className="py-2.5 px-5 text-right font-mono tabular-nums text-amber-400">{formatRupiah(total)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Analisa Harga (AHSP)' : 'Tambah AHSP Baru'} maxWidth="max-w-2xl">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Kode</label>
              <input type="text" value={form.kode} onChange={(e) => setForm({ ...form, kode: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white" />
            </div>
            <CategorySelect
              label="Kategori"
              value={form.kategori}
              categories={categories}
              onChange={(next) => setForm({ ...form, kategori: next })}
              onAddCategory={onAddCategory}
              labelClassName="text-xs text-slate-300"
              selectClassName="w-full h-9 px-2 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
            />
            <div>
              <label className="block text-xs text-slate-300 mb-1">Satuan</label>
              <input type="text" value={form.satuan} onChange={(e) => setForm({ ...form, satuan: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white" />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Overhead (%)</label>
              <input type="number" min={0} max={50} value={form.overheadPct} onChange={(e) => setForm({ ...form, overheadPct: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white" />
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Nama Pekerjaan</label>
            <input required type="text" value={form.namaPekerjaan} onChange={(e) => setForm({ ...form, namaPekerjaan: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">Komponen Koefisien</span>
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    komponen: [...prev.komponen, { id: `c-${Date.now()}`, jenis: 'Bahan', uraian: '', satuan: 'unit', koefisien: 1, hargaSatuan: 0 }],
                  }))
                }
                className="text-[11px] font-medium text-amber-400 hover:text-amber-300 cursor-pointer"
              >
                + Tambah Komponen
              </button>
            </div>
            {form.komponen.map((k, idx) => (
              <div key={k.id} className="grid grid-cols-12 gap-2 items-center">
                <select value={k.jenis} onChange={(e) => updateComp(idx, { jenis: e.target.value as AhspComponent['jenis'] })} className="col-span-2 h-8 px-1.5 rounded-md bg-[#081322] border border-[#1E3552] text-[11px] text-white">
                  <option value="Bahan">Bahan</option>
                  <option value="Tenaga">Tenaga</option>
                  <option value="Peralatan">Alat</option>
                </select>
                <input type="text" value={k.uraian} onChange={(e) => updateComp(idx, { uraian: e.target.value })} placeholder="Uraian" className="col-span-4 h-8 px-2 rounded-md bg-[#081322] border border-[#1E3552] text-xs text-white" />
                <input type="number" step="0.001" value={k.koefisien} onChange={(e) => updateComp(idx, { koefisien: Number(e.target.value) || 0 })} placeholder="Koef" className="col-span-2 h-8 px-2 rounded-md bg-[#081322] border border-[#1E3552] text-xs font-mono text-white" />
                <input type="number" value={k.hargaSatuan} onChange={(e) => updateComp(idx, { hargaSatuan: Number(e.target.value) || 0 })} placeholder="Harga" className="col-span-3 h-8 px-2 rounded-md bg-[#081322] border border-[#1E3552] text-xs font-mono text-white" />
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, komponen: prev.komponen.filter((_, i) => i !== idx) }))}
                  className="col-span-1 p-1.5 text-slate-400 hover:text-rose-400 cursor-pointer flex justify-center"
                  aria-label="Hapus komponen"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer">Simpan AHSP</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget?.namaPekerjaan ?? ''}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteItem(deleteTarget.id);
            onNotify(`AHSP "${deleteTarget.kode}" dihapus.`, 'warning');
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}

interface BackupVolumeViewProps {
  items: BackupVolumeItem[];
  categories: WorkCategory[];
  onAddCategory: (name: string) => WorkCategory | null;
  onAddItem: (item: BackupVolumeItem) => void;
  onUpdateItem: (id: string, patch: Partial<BackupVolumeItem>) => void;
  onDeleteItem: (id: string) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

export function BackupVolumeView({ items, categories: _categories, onAddCategory: _onAddCategory, onAddItem, onUpdateItem, onDeleteItem, onNotify }: BackupVolumeViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BackupVolumeItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BackupVolumeItem | null>(null);

  const [form, setForm] = useState({
    kode: '',
    uraian: '',
    kategori: 'Struktur' as WorkCategory,
    panjang: '10',
    lebar: '1',
    tinggi: '1',
    jumlahUnit: '1',
    pengurang: '0',
    satuan: 'm³',
    gambarRef: 'STR-06 / Rev.0',
  });

  const calcNet = (i: BackupVolumeItem) =>
    Math.max(0, i.panjang * i.lebar * i.tinggi * i.jumlahUnit - i.pengurang);

  const openAdd = () => {
    setEditing(null);
    setForm({
      kode: `BV-${String(items.length + 1).padStart(2, '0')}`,
      uraian: '',
      kategori: 'Struktur',
      panjang: '10',
      lebar: '1',
      tinggi: '1',
      jumlahUnit: '1',
      pengurang: '0',
      satuan: 'm³',
      gambarRef: 'STR-06 / Rev.0',
    });
    setModalOpen(true);
  };

  const openEdit = (item: BackupVolumeItem) => {
    setEditing(item);
    setForm({
      kode: item.kode,
      uraian: item.uraian,
      kategori: item.kategori,
      panjang: String(item.panjang),
      lebar: String(item.lebar),
      tinggi: String(item.tinggi),
      jumlahUnit: String(item.jumlahUnit),
      pengurang: String(item.pengurang),
      satuan: item.satuan,
      gambarRef: item.gambarRef,
    });
    setModalOpen(true);
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!form.uraian.trim()) return;
    const payload = {
      kode: form.kode.trim() || `BV-${String(items.length + 1).padStart(2, '0')}`,
      uraian: form.uraian.trim(),
      kategori: form.kategori,
      satuan: form.satuan.trim() || 'm³',
      panjang: Number(form.panjang) || 0,
      lebar: Number(form.lebar) || 0,
      tinggi: Number(form.tinggi) || 0,
      jumlahUnit: Number(form.jumlahUnit) || 1,
      pengurang: Number(form.pengurang) || 0,
      gambarRef: form.gambarRef.trim() || '-',
    };
    if (editing) {
      onUpdateItem(editing.id, payload);
      onNotify(`Backup volume "${payload.kode}" diperbarui.`);
    } else {
      onAddItem({ id: `BV-${Date.now()}`, ...payload });
      onNotify(`Backup volume "${payload.uraian}" ditambahkan.`);
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-5 kas-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">Backup Volume</h1>
          <p className="text-sm text-slate-400 mt-1">Perhitungan dimensi (P × L × T × Unit − Pengurang) berdasarkan gambar kerja DED.</p>
        </div>
        <button type="button" onClick={openAdd} className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer self-start sm:self-auto">
          <Plus className="w-4 h-4" /> Tambah Perhitungan
        </button>
      </div>

      <div className="kas-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[820px] text-[12.5px]">
            <thead>
              <tr className="bg-[#081424] border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                <th className="py-3 px-4 w-24">Kode</th>
                <th className="py-3 px-4">Uraian Item</th>
                <th className="py-3 px-4">Ref. Gambar</th>
                <th className="py-3 px-4 text-right">P (m)</th>
                <th className="py-3 px-4 text-right">L (m)</th>
                <th className="py-3 px-4 text-right">T (m)</th>
                <th className="py-3 px-4 text-right">Unit</th>
                <th className="py-3 px-4 text-right">Pengurang</th>
                <th className="py-3 px-4 text-right">Vol. Bersih</th>
                <th className="py-3 px-4 text-right w-24">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152842]">
              {items.map((item) => (
                <tr key={item.id} className="hover:bg-[#102038] transition-colors">
                  <td className="py-3 px-4 font-mono text-amber-400">{item.kode}</td>
                  <td className="py-3 px-4 font-medium text-white">{item.uraian}</td>
                  <td className="py-3 px-4 text-sky-400 text-xs font-mono">{item.gambarRef}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">{formatNumberID(item.panjang, 2)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">{formatNumberID(item.lebar, 2)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">{formatNumberID(item.tinggi, 2)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">{item.jumlahUnit}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-rose-300">{item.pengurang > 0 ? `-${formatNumberID(item.pengurang, 2)}` : '0'}</td>
                  <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-emerald-400">{formatNumberID(calcNet(item), 2)} {item.satuan}</td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button type="button" onClick={() => openEdit(item)} className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer" aria-label={`Edit ${item.kode}`}><Pencil className="w-3.5 h-3.5" /></button>
                    <button type="button" onClick={() => setDeleteTarget(item)} className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer" aria-label={`Hapus ${item.kode}`}><Trash2 className="w-3.5 h-3.5" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Backup Volume' : 'Tambah Backup Volume'}>
        <form onSubmit={handleSave} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Kode</label>
              <input type="text" value={form.kode} onChange={(e) => setForm({ ...form, kode: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white" />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Ref. Gambar</label>
              <input type="text" value={form.gambarRef} onChange={(e) => setForm({ ...form, gambarRef: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white" />
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Uraian Item</label>
            <input required type="text" value={form.uraian} onChange={(e) => setForm({ ...form, uraian: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="block text-xs text-slate-300 mb-1">P (m)</label><input type="number" step="0.01" value={form.panjang} onChange={(e) => setForm({ ...form, panjang: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white" /></div>
            <div><label className="block text-xs text-slate-300 mb-1">L (m)</label><input type="number" step="0.01" value={form.lebar} onChange={(e) => setForm({ ...form, lebar: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white" /></div>
            <div><label className="block text-xs text-slate-300 mb-1">T (m)</label><input type="number" step="0.01" value={form.tinggi} onChange={(e) => setForm({ ...form, tinggi: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white" /></div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="block text-xs text-slate-300 mb-1">Unit</label><input type="number" min={1} value={form.jumlahUnit} onChange={(e) => setForm({ ...form, jumlahUnit: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white" /></div>
            <div><label className="block text-xs text-slate-300 mb-1">Pengurang</label><input type="number" step="0.01" min={0} value={form.pengurang} onChange={(e) => setForm({ ...form, pengurang: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white" /></div>
            <div><label className="block text-xs text-slate-300 mb-1">Satuan</label><input type="text" value={form.satuan} onChange={(e) => setForm({ ...form, satuan: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" /></div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer">Simpan Volume</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget?.uraian ?? ''}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteItem(deleteTarget.id);
            onNotify(`Backup volume "${deleteTarget.kode}" dihapus.`, 'warning');
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
