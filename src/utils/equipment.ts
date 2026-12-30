import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { EquipmentItem, Project } from '../types';
import { exportToCsv, formatNumberID, formatRupiah } from './format';
import { escapeHtml } from './print';
import { formatLongDateID, formatShortDateID, getTodayIsoWib } from './workforce';

export type EquipmentLogType = 'Pemakaian' | 'Servis' | 'BBM' | 'Mobilisasi' | 'Inspeksi';
export type EquipmentCondition = 'Baik' | 'Perlu Cek' | 'Rusak';
export type FuelType = 'Solar' | 'Bensin' | 'Listrik' | 'Manual';
export type RentalRateUnit = 'Hari' | 'Jam' | 'Bulan' | 'Buah';

export const RENTAL_RATE_UNITS: RentalRateUnit[] = ['Hari', 'Jam', 'Bulan', 'Buah'];

export function formatRentalRateSuffix(unit?: RentalRateUnit): string {
  switch (unit) {
    case 'Jam':
      return '/jam';
    case 'Bulan':
      return '/bln';
    case 'Buah':
      return '/bh';
    case 'Hari':
    default:
      return '/hr';
  }
}

export interface InspectionChecklist {
  oliMesin: boolean;
  remKemudi: boolean;
  hidrolikKabel: boolean;
  banTrack: boolean;
  aparK3: boolean;
}

export const DEFAULT_CHECKLIST: InspectionChecklist = {
  oliMesin: true,
  remKemudi: true,
  hidrolikKabel: true,
  banTrack: true,
  aparK3: true,
};

export interface EquipmentLogEntry {
  id: string;
  equipmentId: string;
  equipmentKode: string;
  equipmentNama: string;
  tipe: EquipmentLogType;
  tanggal: string; // YYYY-MM-DD
  jamOperasi: number;
  hmAwal?: number;
  hmAkhir?: number;
  bbmLiter?: number;
  biaya: number;
  operator: string;
  lokasi: string;
  catatan: string;
  checklist?: InspectionChecklist;
  servisSelesai?: boolean;
  createdAt: string;
}

export interface EquipmentMeta {
  merkModel?: string;
  tahunBuat?: string;
  noSeri?: string;
  vendorSewa?: string;
  kontrakMulai?: string;
  kontrakSelesai?: string;
  bahanBakar?: FuelType;
  hmSaatIni?: number;
  intervalServisJam?: number;
  hmServisTerakhir?: number;
  kondisi?: EquipmentCondition;
  catatanTeknis?: string;
  lastInspeksiTanggal?: string;
  satuanSewa?: RentalRateUnit;
}

export type EquipmentMetaMap = Record<string, EquipmentMeta>;

const LOG_STORAGE_PREFIX = 'kas_equipment_logs_v1';
const META_STORAGE_PREFIX = 'kas_equipment_meta_v1';

export function loadEquipmentLogs(storageKey: string): EquipmentLogEntry[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as EquipmentLogEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveEquipmentLogs(storageKey: string, logs: EquipmentLogEntry[]): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(logs));
  } catch {
    // Abaikan kegagalan localStorage
  }
}

export function getEquipmentLogStorageKey(projectId?: string | null): string {
  return `${LOG_STORAGE_PREFIX}:${projectId ?? 'default'}`;
}

export function getEquipmentMetaStorageKey(projectId?: string | null): string {
  return `${META_STORAGE_PREFIX}:${projectId ?? 'default'}`;
}

export function loadEquipmentMetaMap(projectId?: string | null): EquipmentMetaMap {
  try {
    const raw = window.localStorage.getItem(getEquipmentMetaStorageKey(projectId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as EquipmentMetaMap) : {};
  } catch {
    return {};
  }
}

export function saveEquipmentMetaMap(projectId: string | null | undefined, map: EquipmentMetaMap): void {
  try {
    window.localStorage.setItem(getEquipmentMetaStorageKey(projectId), JSON.stringify(map));
  } catch {
    // Abaikan kegagalan localStorage
  }
}

export interface ServiceHealth {
  interval: number;
  hmNow: number;
  hmLastService: number;
  hoursSinceService: number;
  hoursRemaining: number;
  pct: number; // 0..100+
  state: 'ok' | 'soon' | 'overdue' | 'untracked';
  label: string;
}

export function computeServiceHealth(meta?: EquipmentMeta): ServiceHealth {
  const interval = Number(meta?.intervalServisJam) || 0;
  const hmNow = Math.max(0, Number(meta?.hmSaatIni) || 0);
  const hmLastService = Math.max(0, Number(meta?.hmServisTerakhir) || 0);

  if (interval <= 0) {
    return {
      interval: 0,
      hmNow,
      hmLastService,
      hoursSinceService: 0,
      hoursRemaining: 0,
      pct: 0,
      state: 'untracked',
      label: 'Belum diatur',
    };
  }

  const hoursSinceService = Math.max(0, hmNow - hmLastService);
  const hoursRemaining = interval - hoursSinceService;
  const pct = Math.min(100, Math.round((hoursSinceService / interval) * 100));

  if (hoursRemaining <= 0) {
    return {
      interval,
      hmNow,
      hmLastService,
      hoursSinceService,
      hoursRemaining,
      pct: 100,
      state: 'overdue',
      label: `Lewat ${formatNumberID(Math.abs(hoursRemaining), 0)} jam`,
    };
  }
  if (hoursRemaining <= Math.max(25, interval * 0.12)) {
    return {
      interval,
      hmNow,
      hmLastService,
      hoursSinceService,
      hoursRemaining,
      pct,
      state: 'soon',
      label: `Sisa ${formatNumberID(hoursRemaining, 0)} jam`,
    };
  }
  return {
    interval,
    hmNow,
    hmLastService,
    hoursSinceService,
    hoursRemaining,
    pct,
    state: 'ok',
    label: `Sisa ${formatNumberID(hoursRemaining, 0)} jam`,
  };
}

export interface ContractStatus {
  daysLeft: number | null;
  state: 'none' | 'active' | 'expiring' | 'expired';
  label: string;
}

export function computeContractStatus(
  eq: EquipmentItem,
  meta?: EquipmentMeta,
  todayIso = getTodayIsoWib(),
): ContractStatus {
  if (eq.kepemilikan !== 'Sewa' || !meta?.kontrakSelesai) {
    return { daysLeft: null, state: 'none', label: '-' };
  }
  const endTs = Date.parse(`${meta.kontrakSelesai.slice(0, 10)}T00:00:00Z`);
  const todayTs = Date.parse(`${todayIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(endTs) || !Number.isFinite(todayTs)) {
    return { daysLeft: null, state: 'none', label: '-' };
  }
  const daysLeft = Math.round((endTs - todayTs) / 86_400_000);
  if (daysLeft < 0) {
    return { daysLeft, state: 'expired', label: `Berakhir ${Math.abs(daysLeft)} hr lalu` };
  }
  if (daysLeft <= 7) {
    return {
      daysLeft,
      state: 'expiring',
      label: daysLeft === 0 ? 'Berakhir hari ini' : `${daysLeft} hari lagi`,
    };
  }
  return { daysLeft, state: 'active', label: `${daysLeft} hari lagi` };
}

export interface UnitMetrics {
  equipment: EquipmentItem;
  meta: EquipmentMeta;
  totalHours: number;
  totalFuelLiter: number;
  fuelCost: number;
  serviceCost: number;
  mobilizationCost: number;
  otherCost: number;
  totalCost: number;
  costPerHour: number;
  logCount: number;
  serviceHealth: ServiceHealth;
  contractStatus: ContractStatus;
}

export function computeUnitMetrics(
  items: EquipmentItem[],
  logs: EquipmentLogEntry[],
  metaMap: EquipmentMetaMap,
): UnitMetrics[] {
  return items.map((eq) => {
    const unitLogs = logs.filter((l) => l.equipmentId === eq.id);
    const totalHours = unitLogs.reduce((s, l) => s + (Number(l.jamOperasi) || 0), 0);
    const totalFuelLiter = unitLogs.reduce((s, l) => s + (Number(l.bbmLiter) || 0), 0);
    const fuelCost = unitLogs
      .filter((l) => l.tipe === 'BBM')
      .reduce((s, l) => s + (Number(l.biaya) || 0), 0);
    const serviceCost = unitLogs
      .filter((l) => l.tipe === 'Servis')
      .reduce((s, l) => s + (Number(l.biaya) || 0), 0);
    const mobilizationCost = unitLogs
      .filter((l) => l.tipe === 'Mobilisasi')
      .reduce((s, l) => s + (Number(l.biaya) || 0), 0);
    const otherCost = unitLogs
      .filter((l) => l.tipe === 'Pemakaian' || l.tipe === 'Inspeksi')
      .reduce((s, l) => s + (Number(l.biaya) || 0), 0);
    const totalCost = fuelCost + serviceCost + mobilizationCost + otherCost;
    const costPerHour = totalHours > 0 ? Math.round(totalCost / totalHours) : 0;
    const meta = metaMap[eq.id] ?? {};

    return {
      equipment: eq,
      meta,
      totalHours,
      totalFuelLiter,
      fuelCost,
      serviceCost,
      mobilizationCost,
      otherCost,
      totalCost,
      costPerHour,
      logCount: unitLogs.length,
      serviceHealth: computeServiceHealth(meta),
      contractStatus: computeContractStatus(eq, meta),
    };
  });
}

export function buildFleetReportHtml(
  metrics: UnitMetrics[],
  project?: Project,
): string {
  const totalRental = metrics
    .filter(
      (m) =>
        m.equipment.kepemilikan === 'Sewa' &&
        m.equipment.status !== 'Perawatan' &&
        (m.meta.satuanSewa ?? 'Hari') === 'Hari',
    )
    .reduce((s, m) => s + (Number(m.equipment.biayaHarian) || 0), 0);
  const totalHours = metrics.reduce((s, m) => s + m.totalHours, 0);
  const totalFuel = metrics.reduce((s, m) => s + m.totalFuelLiter, 0);
  const totalOpsCost = metrics.reduce((s, m) => s + m.totalCost, 0);

  const rowsHtml =
    metrics.length === 0
      ? `<tr><td colspan="10" class="text-center" style="padding:18px;">Belum ada unit peralatan.</td></tr>`
      : metrics
          .map((m, idx) => {
            const eq = m.equipment;
            return `<tr>
              <td class="text-center">${idx + 1}</td>
              <td class="mono">${escapeHtml(eq.kode)}</td>
              <td><strong>${escapeHtml(eq.nama)}</strong>${m.meta.merkModel ? `<br/><span style="font-size:8px;color:#475569;">${escapeHtml(m.meta.merkModel)}</span>` : ''}</td>
              <td class="text-center">${escapeHtml(eq.jenis)}</td>
              <td class="text-center">${escapeHtml(eq.kepemilikan)}</td>
              <td>${escapeHtml(eq.operator || '-')}<br/><span style="font-size:8px;color:#475569;">${escapeHtml(eq.lokasi || '-')}</span></td>
              <td class="text-right mono">${escapeHtml(formatNumberID(m.meta.hmSaatIni ?? 0, 1))} j</td>
              <td class="text-right mono">${escapeHtml(formatNumberID(m.totalHours, 1))} j</td>
              <td class="text-right mono">${escapeHtml(formatRupiah(m.totalCost))}</td>
              <td class="text-center"><strong>${escapeHtml(eq.status)}</strong>${m.meta.kondisi ? `<br/><span style="font-size:7.5px;">${escapeHtml(m.meta.kondisi)}</span>` : ''}</td>
            </tr>`;
          })
          .join('');

  return `
    <div class="doc-header">
      <div class="doc-brand">CV Kurnia Agung Sentosa</div>
      <h1 class="doc-title">Laporan Armada &amp; Operasional Equipment</h1>
      <p class="doc-subtitle">Proyek: ${escapeHtml(project?.nama ?? '-')} &middot; Tanggal Cetak: ${escapeHtml(formatLongDateID(getTodayIsoWib()))}</p>
    </div>

    <div class="kpi-grid">
      <div class="kpi-box">
        <div class="kpi-label">Total Armada</div>
        <div class="kpi-value">${metrics.length} Unit</div>
        <div class="kpi-sub">Sewa aktif: ${escapeHtml(formatRupiah(totalRental))}/hr</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">Total Jam &amp; BBM</div>
        <div class="kpi-value">${escapeHtml(formatNumberID(totalHours, 1))} Jam</div>
        <div class="kpi-sub">BBM: ${escapeHtml(formatNumberID(totalFuel, 1))} Liter</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">Total Biaya Log Ops</div>
        <div class="kpi-value">${escapeHtml(formatRupiah(totalOpsCost))}</div>
        <div class="kpi-sub">BBM, Servis &amp; Mobilisasi</div>
      </div>
    </div>

    <table class="data-table rab-table">
      <thead>
        <tr>
          <th style="width:28px;">No</th>
          <th style="width:68px;">Kode</th>
          <th>Nama Alat / Model</th>
          <th style="width:70px;">Jenis</th>
          <th style="width:74px;">Kepemilikan</th>
          <th>Operator &amp; Lokasi</th>
          <th style="width:62px;">HM Kini</th>
          <th style="width:62px;">Jam Log</th>
          <th style="width:94px;">Biaya Log</th>
          <th style="width:78px;">Status</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        <tr class="total-row">
          <td colspan="7" class="text-right">TOTAL AKUMULASI</td>
          <td class="text-right mono">${escapeHtml(formatNumberID(totalHours, 1))} j</td>
          <td class="text-right mono">${escapeHtml(formatRupiah(totalOpsCost))}</td>
          <td></td>
        </tr>
      </tbody>
    </table>

    <div class="signatures" style="margin-top:28px;">
      <div>
        <div class="sig-role">Disusun Oleh,</div>
        <div class="sig-space"></div>
        <div class="sig-name">Koordinator Peralatan</div>
      </div>
      <div>
        <div class="sig-role">Mengetahui,</div>
        <div class="sig-space"></div>
        <div class="sig-name">${escapeHtml(project?.manajer || 'Manajer Proyek')}</div>
      </div>
    </div>
  `;
}

export function buildEquipmentCardHtml(
  metric: UnitMetrics,
  unitLogs: EquipmentLogEntry[],
  project?: Project,
): string {
  const { equipment: eq, meta, serviceHealth, contractStatus } = metric;
  const rowsHtml =
    unitLogs.length === 0
      ? `<tr><td colspan="6" class="text-center" style="padding:14px;">Belum ada riwayat aktivitas untuk unit ini.</td></tr>`
      : unitLogs
          .slice(0, 30)
          .map(
            (l) => `<tr>
              <td class="text-center mono">${escapeHtml(formatShortDateID(l.tanggal))}</td>
              <td class="text-center"><strong>${escapeHtml(l.tipe)}</strong></td>
              <td class="text-right mono">${l.jamOperasi > 0 ? `${escapeHtml(formatNumberID(l.jamOperasi, 1))} j` : '-'}</td>
              <td class="text-right mono">${l.bbmLiter && l.bbmLiter > 0 ? `${escapeHtml(formatNumberID(l.bbmLiter, 1))} L` : '-'}</td>
              <td class="text-right mono">${l.biaya > 0 ? escapeHtml(formatRupiah(l.biaya)) : '-'}</td>
              <td class="wrap-text">${escapeHtml(l.catatan || '-')}</td>
            </tr>`,
          )
          .join('');

  return `
    <div class="doc-header">
      <div class="doc-brand">CV Kurnia Agung Sentosa</div>
      <h1 class="doc-title">Kartu Riwayat Peralatan</h1>
      <p class="doc-subtitle"><strong>${escapeHtml(eq.kode)} — ${escapeHtml(eq.nama)}</strong> &middot; Proyek: ${escapeHtml(project?.nama ?? '-')}</p>
    </div>

    <div class="meta-grid">
      <div>
        <div class="meta-row"><span class="meta-label">Jenis / Kepemilikan</span><span>:</span><span class="meta-val">${escapeHtml(eq.jenis)} / ${escapeHtml(eq.kepemilikan)}</span></div>
        <div class="meta-row"><span class="meta-label">Merk / Model</span><span>:</span><span class="meta-val">${escapeHtml(meta.merkModel || '-')}</span></div>
        <div class="meta-row"><span class="meta-label">No. Seri / Plat</span><span>:</span><span class="meta-val">${escapeHtml(meta.noSeri || '-')}</span></div>
        <div class="meta-row"><span class="meta-label">Operator / Lokasi</span><span>:</span><span class="meta-val">${escapeHtml(eq.operator || '-')} / ${escapeHtml(eq.lokasi || '-')}</span></div>
      </div>
      <div>
        <div class="meta-row"><span class="meta-label">Status / Kondisi</span><span>:</span><span class="meta-val">${escapeHtml(eq.status)} / ${escapeHtml(meta.kondisi || 'Baik')}</span></div>
        <div class="meta-row"><span class="meta-label">Hour Meter (HM)</span><span>:</span><span class="meta-val">${escapeHtml(formatNumberID(meta.hmSaatIni ?? 0, 1))} jam</span></div>
        <div class="meta-row"><span class="meta-label">Jadwal Servis</span><span>:</span><span class="meta-val">${escapeHtml(serviceHealth.label)}</span></div>
        <div class="meta-row"><span class="meta-label">Vendor / Kontrak</span><span>:</span><span class="meta-val">${escapeHtml(meta.vendorSewa || '-')} ${contractStatus.state !== 'none' ? `(${escapeHtml(contractStatus.label)})` : ''}</span></div>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-box">
        <div class="kpi-label">Total Jam Operasi</div>
        <div class="kpi-value">${escapeHtml(formatNumberID(metric.totalHours, 1))} jam</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">Total BBM</div>
        <div class="kpi-value">${escapeHtml(formatNumberID(metric.totalFuelLiter, 1))} L</div>
        <div class="kpi-sub">${escapeHtml(formatRupiah(metric.fuelCost))}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">Total Biaya Log</div>
        <div class="kpi-value">${escapeHtml(formatRupiah(metric.totalCost))}</div>
        <div class="kpi-sub">Efisiensi: ${metric.costPerHour > 0 ? `${escapeHtml(formatRupiah(metric.costPerHour))}/jam` : '-'}</div>
      </div>
    </div>

    <table class="data-table rab-table">
      <thead>
        <tr>
          <th style="width:74px;">Tanggal</th>
          <th style="width:78px;">Aktivitas</th>
          <th style="width:66px;">Jam</th>
          <th style="width:62px;">BBM</th>
          <th style="width:96px;">Biaya</th>
          <th>Catatan / Keterangan</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <div class="signatures" style="margin-top:26px;">
      <div>
        <div class="sig-role">Operator / Mekanik,</div>
        <div class="sig-space"></div>
        <div class="sig-name">${escapeHtml(eq.operator !== '-' ? eq.operator : 'Operator Lapangan')}</div>
      </div>
      <div>
        <div class="sig-role">Koordinator Peralatan,</div>
        <div class="sig-space"></div>
        <div class="sig-name">${escapeHtml(project?.manajer || 'Manajer Proyek')}</div>
      </div>
    </div>
  `;
}

export function downloadFleetReportPdf(metrics: UnitMetrics[], project?: Project): string {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const totalHours = metrics.reduce((s, m) => s + m.totalHours, 0);
  const totalCost = metrics.reduce((s, m) => s + m.totalCost, 0);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(180, 83, 9);
  doc.text('CV KURNIA AGUNG SENTOSA', 14, 14);
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('LAPORAN ARMADA & OPERASIONAL EQUIPMENT', 148.5, 20, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Proyek: ${project?.nama ?? '-'}  |  Dicetak: ${formatLongDateID(getTodayIsoWib())}`, 148.5, 25, { align: 'center' });

  autoTable(doc, {
    startY: 30,
    head: [['No', 'Kode', 'Nama Alat', 'Jenis', 'Milik/Sewa', 'Status', 'Kondisi', 'HM Kini', 'Jam Log', 'Biaya Log']],
    body: [
      ...metrics.map((m, i) => [
        String(i + 1),
        m.equipment.kode,
        m.equipment.nama,
        m.equipment.jenis,
        m.equipment.kepemilikan,
        m.equipment.status,
        m.meta.kondisi ?? 'Baik',
        `${formatNumberID(m.meta.hmSaatIni ?? 0, 1)} j`,
        `${formatNumberID(m.totalHours, 1)} j`,
        formatRupiah(m.totalCost),
      ]),
      [
        { content: 'TOTAL AKUMULASI', colSpan: 8, styles: { halign: 'right', fontStyle: 'bold', fillColor: [241, 245, 249] } },
        { content: `${formatNumberID(totalHours, 1)} j`, styles: { halign: 'right', fontStyle: 'bold', fillColor: [241, 245, 249] } },
        { content: formatRupiah(totalCost), styles: { halign: 'right', fontStyle: 'bold', fillColor: [241, 245, 249] } },
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [219, 234, 254], textColor: [15, 23, 42], fontSize: 8, halign: 'center' },
    styles: { fontSize: 8, textColor: [15, 23, 42], cellPadding: 2 },
  });

  const fileName = `Equipment-Armada-${(project?.kode || 'Proyek').replace(/\s+/g, '-')}-${getTodayIsoWib()}.pdf`;
  doc.save(fileName);
  return fileName;
}

export function downloadEquipmentCardPdf(
  metric: UnitMetrics,
  unitLogs: EquipmentLogEntry[],
  project?: Project,
): string {
  const { equipment: eq, meta, serviceHealth } = metric;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(180, 83, 9);
  doc.text('CV KURNIA AGUNG SENTOSA', 14, 15);
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text('KARTU RIWAYAT PERALATAN', 105, 22, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`${eq.kode} — ${eq.nama}  |  Proyek: ${project?.nama ?? '-'}`, 105, 27, { align: 'center' });
  doc.line(14, 31, 196, 31);

  doc.setFontSize(9);
  const left = [
    ['Jenis / Milik', `${eq.jenis} / ${eq.kepemilikan}`],
    ['Merk / Model', meta.merkModel || '-'],
    ['No. Seri / Plat', meta.noSeri || '-'],
    ['Operator / Lokasi', `${eq.operator || '-'} / ${eq.lokasi || '-'}`],
  ];
  const right = [
    ['Status / Kondisi', `${eq.status} / ${meta.kondisi || 'Baik'}`],
    ['Hour Meter (HM)', `${formatNumberID(meta.hmSaatIni ?? 0, 1)} jam`],
    ['Jadwal Servis', serviceHealth.label],
    ['Biaya Total Log', formatRupiah(metric.totalCost)],
  ];
  left.forEach(([k, v], i) => {
    doc.setFont('helvetica', 'bold');
    doc.text(`${k}:`, 14, 38 + i * 5.5);
    doc.setFont('helvetica', 'normal');
    doc.text(v.slice(0, 42), 45, 38 + i * 5.5);
  });
  right.forEach(([k, v], i) => {
    doc.setFont('helvetica', 'bold');
    doc.text(`${k}:`, 112, 38 + i * 5.5);
    doc.setFont('helvetica', 'normal');
    doc.text(v.slice(0, 42), 144, 38 + i * 5.5);
  });

  autoTable(doc, {
    startY: 64,
    head: [['Tanggal', 'Aktivitas', 'Jam', 'BBM (L)', 'Biaya', 'Catatan']],
    body: unitLogs.length > 0
      ? unitLogs.slice(0, 40).map((l) => [
          formatShortDateID(l.tanggal),
          l.tipe,
          l.jamOperasi > 0 ? `${formatNumberID(l.jamOperasi, 1)} j` : '-',
          l.bbmLiter && l.bbmLiter > 0 ? `${formatNumberID(l.bbmLiter, 1)} L` : '-',
          l.biaya > 0 ? formatRupiah(l.biaya) : '-',
          l.catatan || '-',
        ])
      : [['-', 'Belum ada riwayat aktivitas.', '-', '-', '-', '-']],
    theme: 'grid',
    headStyles: { fillColor: [219, 234, 254], textColor: [15, 23, 42], fontSize: 8.5, halign: 'center' },
    styles: { fontSize: 8, textColor: [15, 23, 42], cellPadding: 2.2 },
  });

  const fileName = `Kartu-Alat-${eq.kode.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;
  doc.save(fileName);
  return fileName;
}

export function exportEquipmentCsv(
  mode: 'fleet' | 'logs',
  metrics: UnitMetrics[],
  logs: EquipmentLogEntry[],
  project?: Project,
): void {
  const label = (project?.kode || 'Proyek').replace(/\s+/g, '-');
  if (mode === 'fleet') {
    exportToCsv(
      `Equipment-${label}.csv`,
      [
        'Kode', 'Nama Alat', 'Merk/Model', 'No. Seri', 'Jenis', 'Kepemilikan', 'Status', 'Kondisi',
        'Lokasi', 'Operator/PIC', 'HM Saat Ini', 'Status Servis', 'Vendor Sewa', 'Kontrak Selesai',
        'Biaya Sewa', 'Satuan Sewa', 'Total Jam Log', 'Total BBM (L)', 'Total Biaya Log',
      ],
      metrics.map((m) => [
        m.equipment.kode,
        m.equipment.nama,
        m.meta.merkModel ?? '',
        m.meta.noSeri ?? '',
        m.equipment.jenis,
        m.equipment.kepemilikan,
        m.equipment.status,
        m.meta.kondisi ?? 'Baik',
        m.equipment.lokasi,
        m.equipment.operator,
        m.meta.hmSaatIni ?? 0,
        m.serviceHealth.label,
        m.meta.vendorSewa ?? '',
        m.meta.kontrakSelesai ?? '',
        m.equipment.biayaHarian,
        m.meta.satuanSewa ?? 'Hari',
        m.totalHours,
        m.totalFuelLiter,
        m.totalCost,
      ]),
    );
  } else {
    exportToCsv(
      `Log-Equipment-${label}.csv`,
      ['Tanggal', 'Tipe', 'Kode', 'Alat', 'Jam Operasi', 'HM Awal', 'HM Akhir', 'BBM (L)', 'Biaya', 'Operator', 'Lokasi', 'Catatan'],
      logs.map((l) => [
        l.tanggal, l.tipe, l.equipmentKode, l.equipmentNama, l.jamOperasi,
        l.hmAwal ?? '', l.hmAkhir ?? '', l.bbmLiter ?? '', l.biaya,
        l.operator, l.lokasi, l.catatan,
      ]),
    );
  }
}

export function exportEquipmentExcel(
  metrics: UnitMetrics[],
  logs: EquipmentLogEntry[],
  project?: Project,
): void {
  const wb = XLSX.utils.book_new();
  const label = (project?.kode || 'Proyek').replace(/\s+/g, '-');
  const todayIso = getTodayIsoWib();

  const wsFleet = XLSX.utils.aoa_to_sheet([
    ['DAFTAR ARMADA & PERALATAN — CV KURNIA AGUNG SENTOSA'],
    [`Proyek: ${project?.nama ?? '-'}`],
    [`Tanggal: ${formatLongDateID(todayIso)}`],
    [],
    ['No', 'Kode', 'Nama Alat', 'Merk/Model', 'Jenis', 'Kepemilikan', 'Status', 'Kondisi', 'Lokasi', 'Operator/PIC', 'HM Saat Ini', 'Status Servis', 'Biaya Sewa', 'Satuan Sewa', 'Total Jam Log', 'Total BBM (L)', 'Total Biaya Log', 'Biaya/Jam'],
    ...metrics.map((m, i) => [
      i + 1, m.equipment.kode, m.equipment.nama, m.meta.merkModel ?? '', m.equipment.jenis,
      m.equipment.kepemilikan, m.equipment.status, m.meta.kondisi ?? 'Baik', m.equipment.lokasi,
      m.equipment.operator, m.meta.hmSaatIni ?? 0, m.serviceHealth.label, m.equipment.biayaHarian,
      m.meta.satuanSewa ?? 'Hari', m.totalHours, m.totalFuelLiter, m.totalCost, m.costPerHour,
    ]),
  ]);
  wsFleet['!cols'] = [
    { wch: 4 }, { wch: 9 }, { wch: 24 }, { wch: 18 }, { wch: 12 }, { wch: 14 }, { wch: 12 },
    { wch: 11 }, { wch: 18 }, { wch: 16 }, { wch: 11 }, { wch: 15 }, { wch: 14 }, { wch: 11 },
    { wch: 12 }, { wch: 12 }, { wch: 15 }, { wch: 13 },
  ];
  XLSX.utils.book_append_sheet(wb, wsFleet, 'Armada Alat');

  const wsLogs = XLSX.utils.aoa_to_sheet([
    [`LOG OPERASI, BBM, SERVIS & INSPEKSI P2H — ${project?.nama ?? '-'}`],
    [],
    ['Tanggal', 'Tipe', 'Kode', 'Nama Alat', 'Jam Operasi', 'HM Awal', 'HM Akhir', 'BBM (L)', 'Biaya (Rp)', 'Operator', 'Lokasi', 'Catatan'],
    ...logs.map((l) => [
      l.tanggal, l.tipe, l.equipmentKode, l.equipmentNama, l.jamOperasi,
      l.hmAwal ?? '', l.hmAkhir ?? '', l.bbmLiter ?? '', l.biaya,
      l.operator, l.lokasi, l.catatan,
    ]),
  ]);
  wsLogs['!cols'] = [
    { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 24 }, { wch: 11 }, { wch: 10 },
    { wch: 10 }, { wch: 10 }, { wch: 14 }, { wch: 16 }, { wch: 18 }, { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(wb, wsLogs, 'Log & Servis');

  const wsMaint = XLSX.utils.aoa_to_sheet([
    [`JADWAL SERVIS & KONTRAK SEWA — ${project?.nama ?? '-'}`],
    [],
    ['Kode', 'Nama Alat', 'HM Kini', 'HM Servis Terakhir', 'Interval Servis (Jam)', 'Status Servis', 'Vendor Sewa', 'Kontrak Selesai', 'Status Kontrak'],
    ...metrics.map((m) => [
      m.equipment.kode, m.equipment.nama, m.meta.hmSaatIni ?? 0, m.meta.hmServisTerakhir ?? 0,
      m.meta.intervalServisJam ?? 0, m.serviceHealth.label, m.meta.vendorSewa ?? '-',
      m.meta.kontrakSelesai ?? '-', m.contractStatus.label,
    ]),
  ]);
  wsMaint['!cols'] = [
    { wch: 10 }, { wch: 24 }, { wch: 10 }, { wch: 16 }, { wch: 18 }, { wch: 16 },
    { wch: 20 }, { wch: 14 }, { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsMaint, 'Servis & Kontrak');

  XLSX.writeFile(wb, `Equipment-Armada-${label}-${todayIso}.xlsx`);
}
