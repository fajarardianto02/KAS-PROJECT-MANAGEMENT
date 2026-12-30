import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Fuel,
  Gauge,
  Wrench,
} from 'lucide-react';
import { EquipmentItem } from '../../types';
import {
  EquipmentLogEntry,
  EquipmentLogType,
  UnitMetrics,
} from '../../utils/equipment';
import { formatNumberID, formatRupiah } from '../../utils/format';
import { formatShortDateID } from '../../utils/workforce';

interface MaintenancePanelProps {
  metrics: UnitMetrics[];
  readOnly?: boolean;
  onLogAction: (eq: EquipmentItem, type: EquipmentLogType) => void;
  onEditUnit: (eq: EquipmentItem) => void;
  onOpenDetail: (eq: EquipmentItem) => void;
}

export function EquipmentMaintenancePanel({
  metrics,
  readOnly = false,
  onLogAction,
  onEditUnit,
  onOpenDetail,
}: MaintenancePanelProps) {
  const rankUnit = (m: UnitMetrics) => {
    if (m.serviceHealth.state === 'overdue' || m.contractStatus.state === 'expired') return 0;
    if (m.serviceHealth.state === 'soon' || m.contractStatus.state === 'expiring') return 1;
    if (m.meta.kondisi === 'Rusak' || m.meta.kondisi === 'Perlu Cek') return 2;
    if (m.serviceHealth.state === 'ok') return 3;
    return 4;
  };

  const sorted = [...metrics].sort((a, b) => rankUnit(a) - rankUnit(b));
  const overdueCount = metrics.filter((m) => m.serviceHealth.state === 'overdue').length;
  const soonCount = metrics.filter((m) => m.serviceHealth.state === 'soon').length;
  const expiringContractCount = metrics.filter(
    (m) => m.contractStatus.state === 'expiring' || m.contractStatus.state === 'expired',
  ).length;
  const needCheckCount = metrics.filter(
    (m) => m.meta.kondisi === 'Perlu Cek' || m.meta.kondisi === 'Rusak',
  ).length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="kas-card rounded-xl p-3.5">
          <div className="text-[11px] text-slate-400">Servis Jatuh Tempo</div>
          <div className={`font-mono text-xl font-bold mt-1 tabular-nums ${overdueCount > 0 ? 'text-rose-400' : 'text-white'}`}>
            {overdueCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Lewat interval HM</div>
        </div>
        <div className="kas-card rounded-xl p-3.5">
          <div className="text-[11px] text-slate-400">Segera Servis</div>
          <div className={`font-mono text-xl font-bold mt-1 tabular-nums ${soonCount > 0 ? 'text-amber-400' : 'text-white'}`}>
            {soonCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Mendekati batas HM</div>
        </div>
        <div className="kas-card rounded-xl p-3.5">
          <div className="text-[11px] text-slate-400">Kontrak Sewa Mendesak</div>
          <div className={`font-mono text-xl font-bold mt-1 tabular-nums ${expiringContractCount > 0 ? 'text-amber-400' : 'text-white'}`}>
            {expiringContractCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Berakhir ≤ 7 hari / lewat</div>
        </div>
        <div className="kas-card rounded-xl p-3.5">
          <div className="text-[11px] text-slate-400">Kondisi Perlu Cek</div>
          <div className={`font-mono text-xl font-bold mt-1 tabular-nums ${needCheckCount > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
            {needCheckCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Hasil inspeksi P2H</div>
        </div>
      </div>

      <div className="kas-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[920px] text-[12.5px]">
            <thead className="bg-[#081424]">
              <tr className="border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                <th className="py-3 px-4">Unit Alat &amp; Kondisi</th>
                <th className="py-3 px-4 w-56">Progres Jadwal Servis (HM)</th>
                <th className="py-3 px-4">Inspeksi P2H Terakhir</th>
                <th className="py-3 px-4">Kontrak Sewa</th>
                <th className="py-3 px-4 text-right w-56">Tindakan Cepat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152842]">
              {sorted.map((m) => {
                const { equipment: eq, meta, serviceHealth: sh, contractStatus: cs } = m;
                const barCls =
                  sh.state === 'overdue'
                    ? 'bg-rose-500'
                    : sh.state === 'soon'
                      ? 'bg-amber-400'
                      : sh.state === 'ok'
                        ? 'bg-emerald-400'
                        : 'bg-slate-600';
                const conditionCls =
                  meta.kondisi === 'Rusak'
                    ? 'text-rose-400'
                    : meta.kondisi === 'Perlu Cek'
                      ? 'text-amber-400'
                      : 'text-emerald-400';

                return (
                  <tr key={eq.id} className="hover:bg-[#102038] transition-colors">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => onOpenDetail(eq)}
                        className="text-left group cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-amber-400">{eq.kode}</span>
                          <span className="font-medium text-white group-hover:text-amber-300 transition-colors">
                            {eq.nama}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-2">
                          <span>{eq.jenis}</span>
                          <span>·</span>
                          <span className={`font-semibold ${conditionCls}`}>
                            Kondisi: {meta.kondisi ?? 'Baik'}
                          </span>
                        </div>
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      {sh.state === 'untracked' ? (
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                          <Gauge className="w-3.5 h-3.5" />
                          <span>Interval HM belum diatur</span>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] tabular-nums">
                            <span className="font-mono text-slate-200">
                              HM {formatNumberID(sh.hmNow, 1)} / {formatNumberID(sh.hmLastService + sh.interval, 0)}
                            </span>
                            <span
                              className={`font-semibold ${
                                sh.state === 'overdue'
                                  ? 'text-rose-400'
                                  : sh.state === 'soon'
                                    ? 'text-amber-400'
                                    : 'text-emerald-400'
                              }`}
                            >
                              {sh.label}
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-[#081322] overflow-hidden">
                            <div className={`h-full rounded-full ${barCls}`} style={{ width: `${sh.pct}%` }} />
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {meta.lastInspeksiTanggal ? (
                        <div className="flex items-center gap-1.5 text-slate-200">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span>{formatShortDateID(meta.lastInspeksiTanggal)}</span>
                        </div>
                      ) : (
                        <span className="text-slate-500">Belum ada P2H</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {eq.kepemilikan === 'Milik Sendiri' ? (
                        <span className="text-sky-300">Milik Sendiri</span>
                      ) : cs.state === 'none' ? (
                        <span className="text-slate-500">Sewa (tgl belum diisi)</span>
                      ) : (
                        <div>
                          <div className="flex items-center gap-1.5">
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
                              className={`font-semibold ${
                                cs.state === 'expired'
                                  ? 'text-rose-400'
                                  : cs.state === 'expiring'
                                    ? 'text-amber-400'
                                    : 'text-slate-200'
                              }`}
                            >
                              {cs.label}
                            </span>
                          </div>
                          <div className="text-[10.5px] text-slate-400 mt-0.5">
                            s/d {formatShortDateID(meta.kontrakSelesai || '')}
                            {meta.vendorSewa ? ` · ${meta.vendorSewa}` : ''}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {!readOnly ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onLogAction(eq, 'Servis')}
                            className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md border text-[11px] font-medium cursor-pointer ${
                              sh.state === 'overdue'
                                ? 'border-rose-500/50 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                                : 'border-[#243E61] bg-[#081322] text-slate-200 hover:border-amber-400/60 hover:text-amber-300'
                            }`}
                          >
                            <Wrench className="w-3 h-3" /> Servis
                          </button>
                          <button
                            type="button"
                            onClick={() => onLogAction(eq, 'Inspeksi')}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-sky-500/40 bg-sky-500/10 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                          >
                            <ClipboardCheck className="w-3 h-3" /> P2H
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditUnit(eq)}
                            className="h-7 w-7 rounded-md border border-[#243E61] bg-[#081322] text-slate-300 hover:text-amber-300 hover:border-amber-400/50 flex items-center justify-center cursor-pointer"
                            title="Atur interval servis / kontrak"
                            aria-label={`Atur jadwal ${eq.nama}`}
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenDetail(eq)}
                          className="text-xs text-sky-400 hover:underline cursor-pointer"
                        >
                          Lihat Detail
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {sorted.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-xs text-slate-400">
                    Belum ada unit peralatan yang terdaftar.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface AnalyticsPanelProps {
  metrics: UnitMetrics[];
  logs: EquipmentLogEntry[];
  onOpenDetail: (eq: EquipmentItem) => void;
}

const STATUS_COLORS = {
  Digunakan: '#10B981',
  Tersedia: '#38BDF8',
  Perawatan: '#F43F5E',
};

export function EquipmentAnalyticsPanel({ metrics, logs, onOpenDetail }: AnalyticsPanelProps) {
  const statusData = [
    { name: 'Digunakan', value: metrics.filter((m) => m.equipment.status === 'Digunakan').length, color: STATUS_COLORS.Digunakan },
    { name: 'Tersedia', value: metrics.filter((m) => m.equipment.status === 'Tersedia').length, color: STATUS_COLORS.Tersedia },
    { name: 'Perawatan', value: metrics.filter((m) => m.equipment.status === 'Perawatan').length, color: STATUS_COLORS.Perawatan },
  ].filter((d) => d.value > 0);

  const hoursChartData = [...metrics]
    .sort((a, b) => b.totalHours - a.totalHours)
    .slice(0, 8)
    .map((m) => ({
      kode: m.equipment.kode,
      nama: m.equipment.nama,
      jam: Number(m.totalHours.toFixed(1)),
      biaya: m.totalCost,
    }));

  const costBreakdown = [
    {
      name: 'BBM',
      nilai: logs.filter((l) => l.tipe === 'BBM').reduce((s, l) => s + (Number(l.biaya) || 0), 0),
      color: '#F59E0B',
    },
    {
      name: 'Servis',
      nilai: logs.filter((l) => l.tipe === 'Servis').reduce((s, l) => s + (Number(l.biaya) || 0), 0),
      color: '#F43F5E',
    },
    {
      name: 'Mobilisasi',
      nilai: logs.filter((l) => l.tipe === 'Mobilisasi').reduce((s, l) => s + (Number(l.biaya) || 0), 0),
      color: '#38BDF8',
    },
    {
      name: 'Lainnya',
      nilai: logs
        .filter((l) => l.tipe === 'Pemakaian' || l.tipe === 'Inspeksi')
        .reduce((s, l) => s + (Number(l.biaya) || 0), 0),
      color: '#10B981',
    },
  ];

  const totalHours = metrics.reduce((s, m) => s + m.totalHours, 0);
  const totalFuel = metrics.reduce((s, m) => s + m.totalFuelLiter, 0);
  const totalCost = metrics.reduce((s, m) => s + m.totalCost, 0);
  const avgCostPerHour = totalHours > 0 ? Math.round(totalCost / totalHours) : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="kas-card rounded-xl p-3.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Total Jam Operasi</span>
            <Gauge className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="font-mono text-xl font-bold text-white tabular-nums mt-1">
            {formatNumberID(totalHours, 1)} j
          </div>
        </div>
        <div className="kas-card rounded-xl p-3.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Konsumsi BBM</span>
            <Fuel className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="font-mono text-xl font-bold text-amber-400 tabular-nums mt-1">
            {formatNumberID(totalFuel, 1)} L
          </div>
        </div>
        <div className="kas-card rounded-xl p-3.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Total Biaya Log</span>
            <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
          </div>
          <div className="font-mono text-lg sm:text-xl font-bold text-white tabular-nums mt-1">
            {formatRupiah(totalCost)}
          </div>
        </div>
        <div className="kas-card rounded-xl p-3.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Rata-rata / Jam</span>
            <Wrench className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="font-mono text-lg sm:text-xl font-bold text-emerald-400 tabular-nums mt-1">
            {formatRupiah(avgCostPerHour)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="kas-card rounded-xl p-4 lg:col-span-2">
          <h3 className="text-sm font-semibold text-white mb-1">Utilisasi Jam Operasi per Unit</h3>
          <p className="text-[11px] text-slate-400 mb-4">Top 8 unit berdasarkan akumulasi jam kerja log</p>
          {hoursChartData.length === 0 ? (
            <div className="h-[230px] flex items-center justify-center text-xs text-slate-500">
              Belum ada data unit peralatan.
            </div>
          ) : (
            <div className="h-[230px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={hoursChartData} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#162942" />
                  <XAxis dataKey="kode" tick={{ fill: '#94A3B8', fontSize: 11 }} axisLine={{ stroke: '#1E3552' }} />
                  <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} axisLine={{ stroke: '#1E3552' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0B182C',
                      border: '1px solid #243E61',
                      borderRadius: 10,
                      fontSize: 12,
                      color: '#F8FAFC',
                    }}
                    formatter={(val: unknown) => [`${formatNumberID(Number(val) || 0, 1)} jam`, 'Jam Operasi']}
                  />
                  <Bar dataKey="jam" fill="#F59E0B" radius={[6, 6, 0, 0]} maxBarSize={42} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="kas-card rounded-xl p-4">
          <h3 className="text-sm font-semibold text-white mb-1">Distribusi Status</h3>
          <p className="text-[11px] text-slate-400 mb-2">Komposisi kesiapan armada</p>
          {statusData.length === 0 ? (
            <div className="h-[230px] flex items-center justify-center text-xs text-slate-500">
              Belum ada armada.
            </div>
          ) : (
            <>
              <div className="h-[180px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={48}
                      outerRadius={74}
                      paddingAngle={3}
                    >
                      {statusData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0B182C',
                        border: '1px solid #243E61',
                        borderRadius: 10,
                        fontSize: 12,
                        color: '#F8FAFC',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap justify-center gap-3 text-[11px] mt-1">
                {statusData.map((d) => (
                  <span key={d.name} className="inline-flex items-center gap-1.5 text-slate-300">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: d.color }} />
                    {d.name}: <strong className="text-white font-mono">{d.value}</strong>
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="kas-card rounded-xl p-4">
          <h3 className="text-sm font-semibold text-white mb-1">Komposisi Biaya Log</h3>
          <p className="text-[11px] text-slate-400 mb-4">Pengeluaran operasional tercatat</p>
          <div className="space-y-3">
            {costBreakdown.map((item) => {
              const pct = totalCost > 0 ? Math.round((item.nilai / totalCost) * 100) : 0;
              return (
                <div key={item.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300">{item.name}</span>
                    <span className="font-mono text-white tabular-nums">
                      {formatRupiah(item.nilai)}{' '}
                      <span className="text-[10.5px] text-slate-500">({pct}%)</span>
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#081322] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${pct}%`, backgroundColor: item.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="kas-card rounded-xl overflow-hidden lg:col-span-2">
          <div className="px-4 py-3 border-b border-[#1B2F4A]">
            <h3 className="text-sm font-semibold text-white">Efisiensi Biaya per Unit</h3>
            <p className="text-[11px] text-slate-400">Klik baris unit untuk membuka riwayat lengkap</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[600px] text-[12px]">
              <thead className="bg-[#081424]">
                <tr className="border-b border-[#1B2F4A] text-[11px] font-medium text-slate-400">
                  <th className="py-2.5 px-4">Unit</th>
                  <th className="py-2.5 px-3 text-right">HM Kini</th>
                  <th className="py-2.5 px-3 text-right">Jam Log</th>
                  <th className="py-2.5 px-3 text-right">BBM (L)</th>
                  <th className="py-2.5 px-3 text-right">Total Biaya</th>
                  <th className="py-2.5 px-4 text-right">Rp / Jam</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152842]">
                {metrics.map((m) => (
                  <tr
                    key={m.equipment.id}
                    onClick={() => onOpenDetail(m.equipment)}
                    className="hover:bg-[#102038] cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 px-4">
                      <span className="font-mono text-amber-400 text-[11px] mr-1.5">{m.equipment.kode}</span>
                      <span className="text-white font-medium">{m.equipment.nama}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                      {formatNumberID(m.meta.hmSaatIni ?? 0, 1)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-sky-300">
                      {formatNumberID(m.totalHours, 1)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-300">
                      {formatNumberID(m.totalFuelLiter, 1)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200">
                      {formatRupiah(m.totalCost)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-400 font-semibold">
                      {m.costPerHour > 0 ? formatRupiah(m.costPerHour) : '-'}
                    </td>
                  </tr>
                ))}
                {metrics.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-slate-400">
                      Belum ada data unit peralatan.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
