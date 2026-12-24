import { FormEvent, useState } from 'react';
import {
  Building2,
  Calendar,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  User,
} from 'lucide-react';
import { NavRoute, Project, ProjectStatus } from '../../types';
import { formatDateID, formatPercentID, formatRupiah } from '../../utils/format';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';

interface ProjectsViewProps {
  projects: Project[];
  canCreate?: boolean;
  canEditProject?: (projectId: string) => boolean;
  canDeleteProject?: boolean;
  canOpenRab?: boolean;
  onAddProject: (project: Project) => void;
  onUpdateProject: (id: string, patch: Partial<Project>) => void;
  onDeleteProject: (id: string) => void;
  onNavigate: (route: NavRoute) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

export function ProjectsView({
  projects,
  canCreate = true,
  canEditProject = () => true,
  canDeleteProject = true,
  canOpenRab = true,
  onAddProject,
  onUpdateProject,
  onDeleteProject,
  onNavigate,
  onNotify,
}: ProjectsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ProjectStatus>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);

  const [form, setForm] = useState({
    kode: '',
    nama: '',
    klien: '',
    lokasi: '',
    nilaiKontrak: '',
    biayaAktual: '0',
    progressFisik: '0',
    status: 'On Track' as ProjectStatus,
    startDate: '2027-01-10',
    endDate: '2027-07-30',
    manajer: '',
    deskripsi: '',
  });

  const filtered = projects.filter((p) => {
    const matchStatus = statusFilter === 'ALL' || p.status === statusFilter;
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      p.nama.toLowerCase().includes(q) ||
      p.kode.toLowerCase().includes(q) ||
      p.lokasi.toLowerCase().includes(q) ||
      p.klien.toLowerCase().includes(q);
    return matchStatus && matchSearch;
  });

  const openAdd = () => {
    setEditing(null);
    const nextIdx = projects.length + 1;
    setForm({
      kode: `KAS-2026-${String(nextIdx).padStart(3, '0')}`,
      nama: '',
      klien: '',
      lokasi: '',
      nilaiKontrak: '',
      biayaAktual: '0',
      progressFisik: '0',
      status: 'On Track',
      startDate: '2027-01-10',
      endDate: '2027-07-30',
      manajer: '',
      deskripsi: '',
    });
    setModalOpen(true);
  };

  const openEdit = (p: Project) => {
    setEditing(p);
    setForm({
      kode: p.kode,
      nama: p.nama,
      klien: p.klien,
      lokasi: p.lokasi,
      nilaiKontrak: String(p.nilaiKontrak),
      biayaAktual: String(p.biayaAktual),
      progressFisik: String(p.progressFisik),
      status: p.status,
      startDate: p.startDate,
      endDate: p.endDate,
      manajer: p.manajer,
      deskripsi: p.deskripsi,
    });
    setModalOpen(true);
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!form.nama.trim() || !form.lokasi.trim()) return;
    const parsedNilai = Number(form.nilaiKontrak.replace(/\D/g, '')) || 0;
    const parsedAktual = Number(form.biayaAktual.replace(/\D/g, '')) || 0;
    const parsedProgress = Math.min(100, Math.max(0, Number(form.progressFisik) || 0));

    if (editing) {
      onUpdateProject(editing.id, {
        kode: form.kode.trim() || editing.kode,
        nama: form.nama.trim(),
        klien: form.klien.trim() || 'Pemilik Proyek',
        lokasi: form.lokasi.trim(),
        nilaiKontrak: parsedNilai,
        biayaAktual: parsedAktual,
        progressFisik: parsedProgress,
        status: form.status,
        startDate: form.startDate,
        endDate: form.endDate,
        manajer: form.manajer.trim() || '-',
        deskripsi: form.deskripsi.trim() || '-',
      });
      onNotify(`Proyek "${form.nama.trim()}" berhasil diperbarui.`);
    } else {
      const newProj: Project = {
        id: `PRJ-${Date.now()}`,
        kode: form.kode.trim() || `KAS-2026-${String(projects.length + 1).padStart(3, '0')}`,
        nama: form.nama.trim(),
        klien: form.klien.trim() || 'Pemilik Proyek',
        lokasi: form.lokasi.trim(),
        nilaiKontrak: parsedNilai,
        biayaAktual: parsedAktual,
        progressFisik: parsedProgress,
        progressRencana: 0,
        status: form.status,
        startDate: form.startDate,
        endDate: form.endDate,
        manajer: form.manajer.trim() || '-',
        deskripsi: form.deskripsi.trim() || 'Proyek konstruksi baru terdaftar di sistem.',
      };
      onAddProject(newProj);
      onNotify(`Proyek "${newProj.nama}" ditambahkan.`);
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-5 kas-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">
            Daftar &amp; Tata Kelola Proyek
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            {canCreate || canDeleteProject
              ? 'Tambah, ubah, atau hapus kontrak proyek beserta status jadwal dan serapan anggaran.'
              : 'Pantau daftar kontrak proyek beserta status jadwal dan serapan anggaran (mode lihat saja).'}
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 rounded-lg kas-gold-btn px-4 py-2.5 text-[13px] font-semibold text-[#110C04] cursor-pointer self-start sm:self-auto whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Tambah Proyek
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, kode, klien, lokasi..."
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
          />
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#081322] border border-[#1B2F4A]">
          {(['ALL', 'On Track', 'Warning', 'Critical'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-[#E8831A] text-[#110C04] font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {st === 'ALL' ? 'Semua' : st}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="kas-card rounded-xl p-10 text-center text-slate-400 text-sm">
          Belum ada proyek yang sesuai filter pencarian.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filtered.map((p) => {
            const sisa = p.nilaiKontrak - p.biayaAktual;
            const statusColor =
              p.status === 'On Track'
                ? 'text-emerald-400'
                : p.status === 'Warning'
                  ? 'text-amber-400'
                  : 'text-rose-400';

            return (
              <div key={p.id} className="kas-card rounded-xl p-5 flex flex-col gap-5">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-2 max-w-2xl">
                    <div className="flex items-center flex-wrap gap-2 text-xs text-slate-400">
                      <span className="font-mono text-amber-400">{p.kode}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${statusColor}`}>{p.status}</span>
                      <span aria-hidden="true">·</span>
                      <span>{p.klien}</span>
                    </div>
                    <h2 className="font-display font-bold text-lg text-white">{p.nama}</h2>
                    <p className="text-[13px] text-slate-300 leading-relaxed">{p.deskripsi}</p>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs text-slate-400">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-sky-400" /> {p.lokasi}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-amber-400" />
                        {formatDateID(p.startDate)} – {formatDateID(p.endDate)}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-emerald-400" /> {p.manajer}
                      </span>
                    </div>
                  </div>

                  {(canEditProject(p.id) || canDeleteProject || canOpenRab) && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {canEditProject(p.id) && (
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#254063] bg-[#0D1E35] text-xs font-medium text-slate-100 hover:border-amber-400/70 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5 text-amber-400" />
                          Edit
                        </button>
                      )}
                      {canDeleteProject && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(p)}
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-rose-500/35 bg-rose-500/10 text-xs font-medium text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus
                        </button>
                      )}
                      {canOpenRab && (
                        <button
                          type="button"
                          onClick={() => onNavigate('rab')}
                          className="h-9 px-3.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs font-medium text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                        >
                          Buka RAB
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-4 border-t border-[#182C47]">
                  <div>
                    <div className="text-[11.5px] text-slate-400">Nilai Kontrak</div>
                    <div className="font-mono text-[15px] font-bold text-white tabular-nums mt-1">
                      {formatRupiah(p.nilaiKontrak)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-slate-400">Biaya Aktual</div>
                    <div className="font-mono text-[15px] font-bold text-rose-300 tabular-nums mt-1">
                      {formatRupiah(p.biayaAktual)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-slate-400">Sisa Anggaran</div>
                    <div className="font-mono text-[15px] font-bold text-emerald-400 tabular-nums mt-1">
                      {formatRupiah(sisa)}
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-[11.5px] text-slate-400">
                      <span>Progress Fisik</span>
                      <span className="font-mono text-cyan-400 font-semibold tabular-nums">
                        {formatPercentID(p.progressFisik, 1)}
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-[#152944] overflow-hidden mt-2.5">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all duration-300"
                        style={{ width: `${Math.min(100, Math.max(0, p.progressFisik))}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="kas-card rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
        <span className="inline-flex items-center gap-2">
          <Building2 className="w-4 h-4 text-amber-400" />
          {canCreate || canDeleteProject
            ? 'Seluruh perubahan data proyek langsung tersinkronisasi ke KPI Dashboard.'
            : 'Akun Anda memiliki akses lihat saja. Hubungi Super Admin atau Project Manager untuk perubahan data proyek.'}
        </span>
        <button type="button" onClick={() => onNavigate('dashboard')} className="text-sky-400 hover:text-sky-300 font-medium cursor-pointer">
          Lihat di Dashboard →
        </button>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Data Proyek' : 'Tambah Proyek Baru'}
        subtitle="Lengkapi informasi kontrak, jadwal, dan realisasi proyek."
      >
        <form onSubmit={handleSave} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Kode Proyek</label>
              <input type="text" value={form.kode} onChange={(e) => setForm({ ...form, kode: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Status</label>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ProjectStatus })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white">
                <option value="On Track">On Track</option>
                <option value="Warning">Warning</option>
                <option value="Critical">Critical</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Nama Proyek</label>
            <input required type="text" value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Klien / Pemberi Tugas</label>
              <input type="text" value={form.klien} onChange={(e) => setForm({ ...form, klien: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Lokasi</label>
              <input required type="text" value={form.lokasi} onChange={(e) => setForm({ ...form, lokasi: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Nilai Kontrak (Rp)</label>
              <input required type="text" value={form.nilaiKontrak} onChange={(e) => setForm({ ...form, nilaiKontrak: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Biaya Aktual (Rp)</label>
              <input type="text" value={form.biayaAktual} onChange={(e) => setForm({ ...form, biayaAktual: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Progress (%)</label>
              <input type="number" step="0.1" min={0} max={100} value={form.progressFisik} onChange={(e) => setForm({ ...form, progressFisik: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Tanggal Mulai</label>
              <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Tanggal Selesai</label>
              <input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Manajer Proyek</label>
            <input type="text" value={form.manajer} onChange={(e) => setForm({ ...form, manajer: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Deskripsi</label>
            <textarea rows={2} value={form.deskripsi} onChange={(e) => setForm({ ...form, deskripsi: e.target.value })} className="w-full p-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer">
              {editing ? 'Simpan Perubahan' : 'Simpan Proyek'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget?.nama ?? ''}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteProject(deleteTarget.id);
            onNotify(`Proyek "${deleteTarget.nama}" dihapus.`, 'warning');
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
