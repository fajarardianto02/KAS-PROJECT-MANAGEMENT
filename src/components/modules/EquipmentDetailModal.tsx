import {
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Fuel,
  Gauge,
  MapPin,
  Printer,
  User,
  Wrench,
} from 'lucide-react';
import { EquipmentItem } from '../../types';
import { EquipmentLogEntry, EquipmentLogType, UnitMetrics, formatRentalRateSuffix } from '../../utils/equipment';
import { formatNumberID, formatRupiah } from '../../utils/format';
import { formatShortDateID } from '../../utils/workforce';
import { Modal } from '../Modal';

interface EquipmentDetailModalProps {
  metric: UnitMetrics | null;
  unitLogs: EquipmentLogEntry[];
  readOnly?: boolean;
  onClose: () => void;
  onLogAction: (eq: EquipmentItem, type: EquipmentLogType) => void;
  onPrintCard: (metric: UnitMetrics) => void;
}

export function EquipmentDetailModal({
  metric,
  unitLogs,
  readOnly = false,
  onClose,
  onLogAction,
  onPrintCard,
}: EquipmentDetailModalProps) {
  if (!metric) return null;
  const { equipment: eq, meta, serviceHealth: sh, contractStatus: cs } = metric;

  const statusColor =
    eq.status === 'Tersedia'
      ? 'text-emerald-400'
      : eq.status === 'Digunakan'
        ? 'text-amber-400'
        : 'text-rose-400';

  const condColor =
    meta.kondisi === 'Rusak'
      ? 'text-rose-400'
      : meta.kondisi === 'Perlu Cek'
        ? 'text-amber-400'
        : 'text-emerald-400';

  const barCls =
    sh.state === 'overdue'
      ? 'bg-rose-500'
      : sh.state === 'soon'
        ? 'bg-amber-400'
        : sh.state === 'ok'
          ? 'bg-emerald-400'
          : 'bg-slate-600';

  return (
    <Modal
      open={Boolean(metric)}
      onClose={onClose}
      title={`${eq.kode} — ${eq.nama}`}
      subtitle={`${eq.jenis} · ${eq.kepemilikan}${meta.merkModel ? ` · ${meta.merkModel}` : ''}`}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Top Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-lg bg-[#081322] border border-[#1B2F4A] p-3">
            <div className="text-[10.5px] text-slate-400">Status / Kondisi</div>
            <div className={`text-sm font-bold mt-1 ${statusColor}`}>{eq.status}</div>
            <div className={`text-[11px] mt-0.5 ${condColor}`}>{meta.kondisi ?? 'Baik'}</div>
          </div>
          <div className="rounded-lg bg-[#081322] border border-[#1B2F4A] p-3">
            <div className="text-[10.5px] text-slate-400">Hour Meter (HM)</div>
            <div className="font-mono text-sm font-bold text-white mt-1 tabular-nums">
              {formatNumberID(meta.hmSaatIni ?? 0, 1)} j
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
              Log: {formatNumberID(metric.totalHours, 1)} j
            </div>
          </div>
          <div className="rounded-lg bg-[#081322] border border-[#1B2F4A] p-3">
            <div className="text-[10.5px] text-slate-400">Konsumsi BBM</div>
            <div className="font-mono text-sm font-bold text-amber-400 mt-1 tabular-nums">
              {formatNumberID(metric.totalFuelLiter, 1)} L
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
              {formatRupiah(metric.fuelCost)}
            </div>
          </div>
          <div className="rounded-lg bg-[#081322] border border-[#1B2F4A] p-3">
            <div className="text-[10.5px] text-slate-400">Total Biaya Log</div>
            <div className="font-mono text-sm font-bold text-emerald-400 mt-1 tabular-nums">
              {formatRupiah(metric.totalCost)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
              {metric.costPerHour > 0 ? `${formatRupiah(metric.costPerHour)}/j` : '-'}
            </div>
          </div>
        </div>

        {/* Specs & Service Health */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-lg bg-[#081322] border border-[#1B2F4A] p-3.5 space-y-2 text-xs">
            <div className="flex items-center gap-2 text-slate-300">
              <User className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>Operator/PIC: <strong className="text-white">{eq.operator || '-'}</strong></span>
            </div>
            <div className="flex items-center gap-2 text-slate-300">
              <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Lokasi: <strong className="text-white">{eq.lokasi || '-'}</strong></span>
            </div>
            <div className="flex items-center gap-2 text-slate-300">
              <Fuel className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>
                Bahan Bakar: <strong className="text-white">{meta.bahanBakar ?? '-'}</strong>
                {meta.noSeri ? ` · SN: ${meta.noSeri}` : ''}
                {meta.tahunBuat ? ` · Thn ${meta.tahunBuat}` : ''}
              </span>
            </div>
            {eq.kepemilikan === 'Sewa' && (
              <div className="flex items-center gap-2 text-slate-300">
                <CalendarClock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>
                  Sewa: <strong className="text-white">{meta.vendorSewa || '-'}</strong>
                  {eq.biayaHarian > 0 && (
                    <span className="font-mono text-amber-300 ml-1">
                      · {formatRupiah(eq.biayaHarian)}{formatRentalRateSuffix(meta.satuanSewa)}
                    </span>
                  )}
                  {cs.state !== 'none' && (
                    <span className={cs.state === 'expired' ? 'text-rose-400 ml-1' : cs.state === 'expiring' ? 'text-amber-400 ml-1' : 'text-emerald-400 ml-1'}>
                      ({cs.label})
                    </span>
                  )}
                </span>
              </div>
            )}
          </div>

          <div className="rounded-lg bg-[#081322] border border-[#1B2F4A] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-300 font-medium">
                <Gauge className="w-3.5 h-3.5 text-amber-400" /> Status Servis Berkala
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
                {sh.label}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-[#0D1E35] overflow-hidden">
              <div className={`h-full rounded-full transition-all ${barCls}`} style={{ width: `${sh.pct}%` }} />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
              <span>Servis terakhir: HM {formatNumberID(sh.hmLastService, 0)}</span>
              <span>Interval: {sh.interval > 0 ? `${formatNumberID(sh.interval, 0)} jam` : '-'}</span>
            </div>
            {meta.lastInspeksiTanggal && (
              <div className="text-[11px] text-emerald-400 flex items-center gap-1.5 pt-1 border-t border-[#152842]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Inspeksi P2H terakhir: {formatShortDateID(meta.lastInspeksiTanggal)}
              </div>
            )}
          </div>
        </div>

        {meta.catatanTeknis && (
          <div className="rounded-lg bg-[#081322] border border-[#1B2F4A] px-3.5 py-2.5 text-xs text-slate-300">
            <span className="text-slate-400 font-medium">Catatan Teknis: </span>
            {meta.catatanTeknis}
          </div>
        )}

        {/* Quick Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && (
            <>
              <button
                type="button"
                onClick={() => onLogAction(eq, 'Pemakaian')}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#E8831A] text-[#110C04] text-xs font-semibold cursor-pointer hover:bg-[#F59E0B]"
              >
                <ClipboardList className="w-3.5 h-3.5" /> Catat Pakai
              </button>
              <button
                type="button"
                onClick={() => onLogAction(eq, 'BBM')}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-300 text-xs font-medium cursor-pointer hover:bg-amber-500/20"
              >
                <Fuel className="w-3.5 h-3.5" /> Isi BBM
              </button>
              <button
                type="button"
                onClick={() => onLogAction(eq, 'Servis')}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-300 text-xs font-medium cursor-pointer hover:bg-rose-500/20"
              >
                <Wrench className="w-3.5 h-3.5" /> Servis
              </button>
              <button
                type="button"
                onClick={() => onLogAction(eq, 'Inspeksi')}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-sky-500/40 bg-sky-500/10 text-sky-300 text-xs font-medium cursor-pointer hover:bg-sky-500/20"
              >
                <ClipboardCheck className="w-3.5 h-3.5" /> Inspeksi P2H
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onPrintCard(metric)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#243E61] bg-[#081322] text-slate-200 text-xs font-medium cursor-pointer hover:border-amber-400/60 ml-auto"
          >
            <Printer className="w-3.5 h-3.5" /> Cetak Kartu Alat
          </button>
        </div>

        {/* Unit Log Timeline */}
        <div className="border-t border-[#1B2F4A] pt-3">
          <div className="text-xs font-semibold text-white mb-2.5">
            Riwayat Aktivitas Unit ({unitLogs.length})
          </div>
          {unitLogs.length === 0 ? (
            <div className="text-xs text-slate-500 py-4 text-center rounded-lg bg-[#081322] border border-[#152842]">
              Belum ada catatan pemakaian, BBM, servis, atau inspeksi untuk unit ini.
            </div>
          ) : (
            <div className="space-y-2 max-h-[240px] overflow-y-auto pr-1">
              {unitLogs.slice(0, 15).map((l) => {
                const badgeCls =
                  l.tipe === 'Pemakaian'
                    ? 'text-emerald-400'
                    : l.tipe === 'Servis'
                      ? 'text-rose-400'
                      : l.tipe === 'BBM'
                        ? 'text-amber-400'
                        : l.tipe === 'Inspeksi'
                          ? 'text-sky-400'
                          : 'text-indigo-300';
                return (
                  <div
                    key={l.id}
                    className="rounded-lg bg-[#081322] border border-[#152842] px-3 py-2 text-xs flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-semibold ${badgeCls}`}>
                        {l.tipe}
                        {l.servisSelesai ? ' (Selesai)' : ''}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {formatShortDateID(l.tanggal)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-300 tabular-nums">
                      {l.jamOperasi > 0 && <span>Jam: {formatNumberID(l.jamOperasi, 1)} j</span>}
                      {l.hmAkhir !== undefined && l.hmAkhir > 0 && (
                        <span>HM: {formatNumberID(l.hmAwal ?? 0, 1)} → {formatNumberID(l.hmAkhir, 1)}</span>
                      )}
                      {l.bbmLiter !== undefined && l.bbmLiter > 0 && (
                        <span className="text-amber-300">BBM: {formatNumberID(l.bbmLiter, 1)} L</span>
                      )}
                      {l.biaya > 0 && <span className="text-emerald-300">{formatRupiah(l.biaya)}</span>}
                      <span>PIC: {l.operator}</span>
                    </div>
                    {l.catatan && <div className="text-[11px] text-slate-400">{l.catatan}</div>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
