import { FormEvent, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import {
  ProcurementOrder,
  Vendor,
  WorkCategory,
} from '../../types';
import { formatDateID, formatRupiah } from '../../utils/format';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';

export { MaterialsView } from './MaterialsView';
export type { MaterialsViewProps, MaterialLogEntry, MaterialTxType } from './MaterialsView';
export { EquipmentView } from './EquipmentView';
export type { EquipmentViewProps, EquipmentLogEntry, EquipmentLogType } from './EquipmentView';

interface ProcurementViewProps {
  orders: ProcurementOrder[];
  vendors: Vendor[];
  onAddOrder: (order: ProcurementOrder) => void;
  onUpdateOrder: (id: string, patch: Partial<ProcurementOrder>) => void;
  onDeleteOrder: (id: string) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

export function ProcurementView({
  orders,
  vendors,
  onAddOrder,
  onUpdateOrder,
  onDeleteOrder,
  onNotify,
}: ProcurementViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProcurementOrder | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProcurementOrder | null>(null);

  const [form, setForm] = useState({
    nomorPo: '',
    vendor: vendors[0]?.nama ?? '',
    item: '',
    kategori: 'Struktur' as WorkCategory,
    jumlah: '1 paket',
    nilai: '',
    estimasiTiba: '2026-12-30',
    status: 'Menunggu Persetujuan' as ProcurementOrder['status'],
  });

  const openAdd = () => {
    setEditing(null);
    setForm({
      nomorPo: `PO/KAS/2026/${String(orders.length + 1).padStart(3, '0')}`,
      vendor: vendors[0]?.nama ?? '',
      item: '',
      kategori: 'Struktur',
      jumlah: '1 paket',
      nilai: '',
      estimasiTiba: '2026-12-30',
      status: 'Menunggu Persetujuan',
    });
    setModalOpen(true);
  };

  const openEdit = (po: ProcurementOrder) => {
    setEditing(po);
    setForm({
      nomorPo: po.nomorPo,
      vendor: po.vendor,
      item: po.item,
      kategori: po.kategori,
      jumlah: po.jumlah,
      nilai: String(po.nilai),
      estimasiTiba: po.estimasiTiba,
      status: po.status,
    });
    setModalOpen(true);
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!form.item.trim()) return;
    const payload = {
      nomorPo: form.nomorPo.trim() || `PO/KAS/2026/${String(orders.length + 1).padStart(3, '0')}`,
      vendor: form.vendor,
      item: form.item.trim(),
      kategori: form.kategori,
      jumlah: form.jumlah,
      nilai: Number(form.nilai.replace(/\D/g, '')) || 0,
      estimasiTiba: form.estimasiTiba,
      status: form.status,
    };
    if (editing) {
      onUpdateOrder(editing.id, payload);
      onNotify(`Purchase Order ${payload.nomorPo} diperbarui.`);
    } else {
      onAddOrder({ id: `PO-${Date.now()}`, ...payload, tanggalOrder: '2026-12-21' });
      onNotify(`Purchase Order ${payload.nomorPo} diajukan.`);
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-5 kas-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">Procurement (Purchase Order)</h1>
          <p className="text-sm text-slate-400 mt-1">Tambah, edit, atau hapus pengajuan PO material dan jasa proyek.</p>
        </div>
        <button type="button" onClick={openAdd} className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer self-start sm:self-auto">
          <Plus className="w-4 h-4" /> Buat PO Baru
        </button>
      </div>

      <div className="kas-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[820px] text-[12.5px]">
            <thead>
              <tr className="bg-[#081424] border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                <th className="py-3 px-4">No. PO</th>
                <th className="py-3 px-4">Item &amp; Vendor</th>
                <th className="py-3 px-4">Jumlah</th>
                <th className="py-3 px-4 text-right">Nilai PO</th>
                <th className="py-3 px-4">Estimasi Tiba</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right w-24">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152842]">
              {orders.map((po) => (
                <tr key={po.id} className="hover:bg-[#102038] transition-colors">
                  <td className="py-3 px-4 font-mono text-amber-400 text-xs whitespace-nowrap">{po.nomorPo}</td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-white">{po.item}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{po.vendor} · {po.kategori}</div>
                  </td>
                  <td className="py-3 px-4 text-slate-300">{po.jumlah}</td>
                  <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-white whitespace-nowrap">{formatRupiah(po.nilai)}</td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">{formatDateID(po.estimasiTiba)}</td>
                  <td className="py-3 px-4">
                    <select
                      value={po.status}
                      onChange={(e) => {
                        const next = e.target.value as ProcurementOrder['status'];
                        onUpdateOrder(po.id, { status: next });
                        onNotify(`Status ${po.nomorPo} diperbarui ke ${next}.`);
                      }}
                      className="h-8 rounded-md bg-[#081322] border border-[#1E3552] px-2 text-xs text-white focus:outline-none focus:border-[#E8831A]"
                    >
                      <option value="Draft">Draft</option>
                      <option value="Menunggu Persetujuan">Menunggu Persetujuan</option>
                      <option value="Disetujui">Disetujui</option>
                      <option value="Diterima">Diterima</option>
                    </select>
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button type="button" onClick={() => openEdit(po)} className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer" aria-label={`Edit ${po.nomorPo}`}><Pencil className="w-3.5 h-3.5" /></button>
                    <button type="button" onClick={() => setDeleteTarget(po)} className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer" aria-label={`Hapus ${po.nomorPo}`}><Trash2 className="w-3.5 h-3.5" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Purchase Order' : 'Buat Purchase Order Baru'}>
        <form onSubmit={handleSave} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-xs text-slate-300 mb-1">No. PO</label><input type="text" value={form.nomorPo} onChange={(e) => setForm({ ...form, nomorPo: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white" /></div>
            <div><label className="block text-xs text-slate-300 mb-1">Vendor</label><select value={form.vendor} onChange={(e) => setForm({ ...form, vendor: e.target.value })} className="w-full h-9 px-2 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white">{vendors.map((v) => <option key={v.id} value={v.nama}>{v.nama}</option>)}</select></div>
          </div>
          <div><label className="block text-xs text-slate-300 mb-1">Nama Item Pengadaan</label><input required type="text" value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" /></div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="block text-xs text-slate-300 mb-1">Kategori</label><select value={form.kategori} onChange={(e) => setForm({ ...form, kategori: e.target.value as WorkCategory })} className="w-full h-9 px-2 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"><option value="Struktur">Struktur</option><option value="Arsitektur">Arsitektur</option><option value="MEP">MEP</option><option value="Pekerjaan Lain">Pekerjaan Lain</option></select></div>
            <div><label className="block text-xs text-slate-300 mb-1">Jumlah</label><input type="text" value={form.jumlah} onChange={(e) => setForm({ ...form, jumlah: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" /></div>
            <div><label className="block text-xs text-slate-300 mb-1">Nilai (Rp)</label><input required type="text" value={form.nilai} onChange={(e) => setForm({ ...form, nilai: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white" /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-xs text-slate-300 mb-1">Estimasi Tiba</label><input type="date" value={form.estimasiTiba} onChange={(e) => setForm({ ...form, estimasiTiba: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white" /></div>
            <div><label className="block text-xs text-slate-300 mb-1">Status</label><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ProcurementOrder['status'] })} className="w-full h-9 px-2 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"><option value="Draft">Draft</option><option value="Menunggu Persetujuan">Menunggu Persetujuan</option><option value="Disetujui">Disetujui</option><option value="Diterima">Diterima</option></select></div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer">Simpan PO</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget?.nomorPo ?? ''}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteOrder(deleteTarget.id);
            onNotify(`PO "${deleteTarget.nomorPo}" dihapus.`, 'warning');
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}

interface VendorsViewProps {
  vendors: Vendor[];
  onAddVendor: (vendor: Vendor) => void;
  onUpdateVendor: (id: string, patch: Partial<Vendor>) => void;
  onDeleteVendor: (id: string) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

export function VendorsView({ vendors, onAddVendor, onUpdateVendor, onDeleteVendor, onNotify }: VendorsViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Vendor | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Vendor | null>(null);

  const [form, setForm] = useState({
    nama: '',
    bidang: '',
    kontak: '',
    telepon: '',
    email: '',
    kota: '',
    status: 'Aktif' as Vendor['status'],
  });

  const openAdd = () => {
    setEditing(null);
    setForm({ nama: '', bidang: '', kontak: '', telepon: '', email: '', kota: '', status: 'Aktif' });
    setModalOpen(true);
  };

  const openEdit = (v: Vendor) => {
    setEditing(v);
    setForm({ nama: v.nama, bidang: v.bidang, kontak: v.kontak, telepon: v.telepon, email: v.email, kota: v.kota, status: v.status });
    setModalOpen(true);
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!form.nama.trim()) return;
    const payload = {
      nama: form.nama.trim(),
      bidang: form.bidang.trim() || 'Material Umum',
      kontak: form.kontak.trim() || '-',
      telepon: form.telepon.trim() || '-',
      email: form.email.trim() || '-',
      kota: form.kota.trim() || '-',
      status: form.status,
    };
    if (editing) {
      onUpdateVendor(editing.id, payload);
      onNotify(`Vendor "${payload.nama}" diperbarui.`);
    } else {
      onAddVendor({ id: `VND-${Date.now()}`, ...payload });
      onNotify(`Vendor "${payload.nama}" ditambahkan.`);
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-5 kas-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">Direktori Vendors</h1>
          <p className="text-sm text-slate-400 mt-1">Tambah, edit, atau hapus data pemasok material dan subkontraktor.</p>
        </div>
        <button type="button" onClick={openAdd} className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer self-start sm:self-auto">
          <Plus className="w-4 h-4" /> Tambah Vendor
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {vendors.map((v) => (
          <div key={v.id} className="kas-card rounded-xl p-5 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-slate-400">{v.kota}</span>
                <div className="flex items-center gap-2">
                  <span className={v.status === 'Aktif' ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'}>{v.status}</span>
                  <button type="button" onClick={() => openEdit(v)} className="p-1 rounded text-slate-400 hover:text-amber-400 cursor-pointer" aria-label={`Edit ${v.nama}`}><Pencil className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => setDeleteTarget(v)} className="p-1 rounded text-slate-400 hover:text-rose-400 cursor-pointer" aria-label={`Hapus ${v.nama}`}><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>
              <h3 className="font-display font-semibold text-[15.5px] text-white">{v.nama}</h3>
              <p className="text-xs text-sky-400 mt-0.5">{v.bidang}</p>
            </div>
            <div className="pt-3 border-t border-[#152842] grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-300">
              <span>PIC: {v.kontak}</span>
              <span className="font-mono text-slate-400">{v.telepon}</span>
              <span className="sm:col-span-2 text-slate-400 truncate">{v.email}</span>
            </div>
          </div>
        ))}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Vendor' : 'Tambah Vendor Baru'}>
        <form onSubmit={handleSave} className="space-y-3.5">
          <div><label className="block text-xs text-slate-300 mb-1">Nama Perusahaan</label><input required type="text" value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-xs text-slate-300 mb-1">Bidang Usaha</label><input type="text" value={form.bidang} onChange={(e) => setForm({ ...form, bidang: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" /></div>
            <div><label className="block text-xs text-slate-300 mb-1">Status</label><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Vendor['status'] })} className="w-full h-9 px-2 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"><option value="Aktif">Aktif</option><option value="Evaluasi">Evaluasi</option></select></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-xs text-slate-300 mb-1">Kota</label><input type="text" value={form.kota} onChange={(e) => setForm({ ...form, kota: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" /></div>
            <div><label className="block text-xs text-slate-300 mb-1">Kontak PIC</label><input type="text" value={form.kontak} onChange={(e) => setForm({ ...form, kontak: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-xs text-slate-300 mb-1">Telepon</label><input type="text" value={form.telepon} onChange={(e) => setForm({ ...form, telepon: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" /></div>
            <div><label className="block text-xs text-slate-300 mb-1">Email</label><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" /></div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer">Simpan Vendor</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget?.nama ?? ''}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteVendor(deleteTarget.id);
            onNotify(`Vendor "${deleteTarget.nama}" dihapus.`, 'warning');
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
