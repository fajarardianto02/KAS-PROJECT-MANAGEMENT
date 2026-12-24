import { FormEvent, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import {
  ProjectTask,
  TaskPriority,
  TaskStatus,
  WorkCategory,
} from '../../types';
import { formatDateID } from '../../utils/format';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';

export { ScheduleView } from './ScheduleView';
export { ProgressView } from './ProgressView';

interface TasksViewProps {
  tasks: ProjectTask[];
  readOnly?: boolean;
  onAddTask: (task: ProjectTask) => void;
  onUpdateTask: (id: string, patch: Partial<ProjectTask>) => void;
  onDeleteTask: (id: string) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

export function TasksView({ tasks, readOnly = false, onAddTask, onUpdateTask, onDeleteTask, onNotify }: TasksViewProps) {
  const [filterStatus, setFilterStatus] = useState<'ALL' | TaskStatus>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectTask | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectTask | null>(null);

  const [form, setForm] = useState({
    judul: '',
    kategori: 'Struktur' as WorkCategory,
    pic: '',
    deadline: '2026-12-28',
    prioritas: 'Sedang' as TaskPriority,
    status: 'Belum Mulai' as TaskStatus,
    catatan: '',
  });

  const filtered = tasks.filter((t) => filterStatus === 'ALL' || t.status === filterStatus);

  const openAdd = () => {
    setEditing(null);
    setForm({ judul: '', kategori: 'Struktur', pic: '', deadline: '2026-12-28', prioritas: 'Sedang', status: 'Belum Mulai', catatan: '' });
    setModalOpen(true);
  };

  const openEdit = (t: ProjectTask) => {
    setEditing(t);
    setForm({ judul: t.judul, kategori: t.kategori, pic: t.pic, deadline: t.deadline, prioritas: t.prioritas, status: t.status, catatan: t.catatan });
    setModalOpen(true);
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!form.judul.trim()) return;
    const payload = { ...form, judul: form.judul.trim(), pic: form.pic.trim() || '-', catatan: form.catatan.trim() || '-' };
    if (editing) {
      onUpdateTask(editing.id, payload);
      onNotify(`Tugas "${payload.judul}" diperbarui.`);
    } else {
      onAddTask({ id: `TSK-${Date.now()}`, ...payload });
      onNotify('Tugas baru berhasil ditambahkan.');
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-5 kas-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">Manajemen Tugas (Tasks)</h1>
          <p className="text-sm text-slate-400 mt-1">
            {readOnly
              ? 'Pantau daftar tindak lanjut teknis & koordinasi lapangan (mode lihat saja).'
              : 'Tambah, edit, atau hapus daftar tindak lanjut teknis & koordinasi lapangan.'}
          </p>
        </div>
        {!readOnly && (
          <button type="button" onClick={openAdd} className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer self-start sm:self-auto">
            <Plus className="w-4 h-4" /> Tambah Tugas
          </button>
        )}
      </div>

      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#081322] border border-[#1B2F4A]">
        {(['ALL', 'Belum Mulai', 'Sedang Berjalan', 'Review', 'Selesai'] as const).map((st) => (
          <button key={st} type="button" onClick={() => setFilterStatus(st)} className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${filterStatus === st ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'}`}>
            {st === 'ALL' ? 'Semua' : st}
          </button>
        ))}
      </div>

      <div className="kas-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[760px] text-[12.5px]">
            <thead>
              <tr className="bg-[#081424] border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                <th className="py-3 px-4">Tugas &amp; Catatan</th>
                <th className="py-3 px-4">Kategori</th>
                <th className="py-3 px-4">PIC</th>
                <th className="py-3 px-4">Prioritas</th>
                <th className="py-3 px-4">Deadline</th>
                <th className="py-3 px-4">Status</th>
                {!readOnly && <th className="py-3 px-4 text-right w-24">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152842]">
              {filtered.map((t) => (
                <tr key={t.id} className="hover:bg-[#102038] transition-colors">
                  <td className="py-3.5 px-4">
                    <div className="font-medium text-white">{t.judul}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{t.catatan}</div>
                  </td>
                  <td className="py-3.5 px-4 text-slate-300">{t.kategori}</td>
                  <td className="py-3.5 px-4 text-slate-200">{t.pic}</td>
                  <td className="py-3.5 px-4">
                    <span className={`font-semibold text-[11.5px] ${t.prioritas === 'Tinggi' ? 'text-rose-400' : t.prioritas === 'Sedang' ? 'text-amber-400' : 'text-sky-400'}`}>{t.prioritas}</span>
                  </td>
                  <td className="py-3.5 px-4 font-mono text-[12px] text-slate-300 tabular-nums whitespace-nowrap">{formatDateID(t.deadline)}</td>
                  <td className="py-3.5 px-4">
                    {readOnly ? (
                      <span className="text-xs font-medium text-slate-200">{t.status}</span>
                    ) : (
                      <select
                        value={t.status}
                        onChange={(e) => {
                          const next = e.target.value as TaskStatus;
                          onUpdateTask(t.id, { status: next });
                          onNotify(`Status tugas diperbarui ke "${next}".`);
                        }}
                        className="h-8 rounded-md bg-[#081322] border border-[#1E3552] px-2.5 text-xs text-white focus:outline-none focus:border-[#E8831A]"
                      >
                        <option value="Belum Mulai">Belum Mulai</option>
                        <option value="Sedang Berjalan">Sedang Berjalan</option>
                        <option value="Review">Review</option>
                        <option value="Selesai">Selesai</option>
                      </select>
                    )}
                  </td>
                  {!readOnly && (
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <button type="button" onClick={() => openEdit(t)} className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer" aria-label={`Edit ${t.judul}`}><Pencil className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => setDeleteTarget(t)} className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer" aria-label={`Hapus ${t.judul}`}><Trash2 className="w-3.5 h-3.5" /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Tugas' : 'Tambah Tugas Baru'}>
        <form onSubmit={handleSave} className="space-y-3.5">
          <div><label className="block text-xs text-slate-300 mb-1">Judul Tugas</label><input required type="text" value={form.judul} onChange={(e) => setForm({ ...form, judul: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" /></div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="block text-xs text-slate-300 mb-1">Kategori</label><select value={form.kategori} onChange={(e) => setForm({ ...form, kategori: e.target.value as WorkCategory })} className="w-full h-9 px-2 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"><option value="Struktur">Struktur</option><option value="Arsitektur">Arsitektur</option><option value="MEP">MEP</option><option value="Pekerjaan Lain">Pekerjaan Lain</option></select></div>
            <div><label className="block text-xs text-slate-300 mb-1">Prioritas</label><select value={form.prioritas} onChange={(e) => setForm({ ...form, prioritas: e.target.value as TaskPriority })} className="w-full h-9 px-2 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"><option value="Tinggi">Tinggi</option><option value="Sedang">Sedang</option><option value="Rendah">Rendah</option></select></div>
            <div><label className="block text-xs text-slate-300 mb-1">Status</label><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as TaskStatus })} className="w-full h-9 px-2 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"><option value="Belum Mulai">Belum Mulai</option><option value="Sedang Berjalan">Sedang Berjalan</option><option value="Review">Review</option><option value="Selesai">Selesai</option></select></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-xs text-slate-300 mb-1">PIC</label><input type="text" value={form.pic} onChange={(e) => setForm({ ...form, pic: e.target.value })} placeholder="Nama penanggung jawab" className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" /></div>
            <div><label className="block text-xs text-slate-300 mb-1">Deadline</label><input type="date" value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white" /></div>
          </div>
          <div><label className="block text-xs text-slate-300 mb-1">Catatan</label><textarea rows={2} value={form.catatan} onChange={(e) => setForm({ ...form, catatan: e.target.value })} className="w-full p-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" /></div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer">Simpan Tugas</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget?.judul ?? ''}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteTask(deleteTarget.id);
            onNotify('Tugas berhasil dihapus.', 'warning');
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
