import * as XLSX from 'xlsx';
import { ProgressReport, Project, RabItem } from '../types';

const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function toRoman(num: number): string {
  const n = Math.max(1, Math.floor(num));
  const pairs: [number, string][] = [
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let rem = n;
  let out = '';
  for (const [val, sym] of pairs) {
    while (rem >= val) {
      out += sym;
      rem -= val;
    }
  }
  return out;
}

export function formatLongDateID(isoDate?: string): string {
  if (!isoDate) return '-';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = String(Number(match[3])).padStart(2, '0');
  const monthName = MONTHS_ID[monthIdx];
  if (!monthName) return isoDate;
  return `${day} ${monthName} ${year}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function calcDurationDays(startIso?: string, endIso?: string): number {
  if (!startIso || !endIso) return 0;
  const s = new Date(`${startIso}T00:00:00`);
  const e = new Date(`${endIso}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 0;
  const diff = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  return Math.max(1, diff);
}

export function formatWeekPeriod(startIso?: string, endIso?: string): string {
  if (!startIso && !endIso) return '';
  if (startIso && endIso) return `${formatLongDateID(startIso)} s/d ${formatLongDateID(endIso)}`;
  return formatLongDateID(startIso || endIso);
}

export function parseLocalizedDecimal(raw: string): number {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return 0;
  // Support Indonesian comma decimal (e.g. "12,50" or "1.250,50") and standard dot decimal
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');
  let normalized = cleaned;
  if (hasComma && hasDot) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    normalized = cleaned.replace(',', '.');
  }
  const num = Number(normalized);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

export interface OpnameComputedRow {
  item: RabItem;
  nomor: number;
  jumlahHarga: number;
  bobotPct: number;
  volSdLalu: number;
  volMingguIni: number;
  volSdIni: number;
  tahapPct: number;
  progSdLalu: number;
  progMingguIni: number;
  progSdIni: number;
  keterangan: string;
  isOverVolume: boolean;
}

export interface OpnameComputedGroup {
  roman: string;
  kategori: string;
  rows: OpnameComputedRow[];
  subtotalHarga: number;
  subtotalBobot: number;
  subtotalProgSdLalu: number;
  subtotalProgMingguIni: number;
  subtotalProgSdIni: number;
}

export interface WeekOpnameComputation {
  groups: OpnameComputedGroup[];
  grandTotalHarga: number;
  grandTotalBobot: number;
  totalProgSdLalu: number;
  totalProgMingguIni: number;
  totalProgSdIni: number;
  plannedPct: number;
  deviationPct: number;
  hasAnyOpnameEntries: boolean;
}

export function computeWeekOpname(
  rabItems: RabItem[],
  reportsAsc: ProgressReport[],
  targetReport: ProgressReport | null,
): WeekOpnameComputation {
  const grandTotalHarga = rabItems.reduce(
    (sum, item) => sum + Math.max(0, item.volume) * Math.max(0, item.hargaSatuan),
    0,
  );

  // Preserve category order of appearance in RAB
  const categoryOrder: string[] = [];
  const categoryMap = new Map<string, RabItem[]>();
  for (const item of rabItems) {
    const key = item.kategori?.trim() || 'Pekerjaan Lain';
    if (!categoryMap.has(key)) {
      categoryOrder.push(key);
      categoryMap.set(key, []);
    }
    categoryMap.get(key)!.push(item);
  }

  const targetWeek = targetReport?.mingguKe ?? 0;
  const currentEntries = targetReport?.opnameItems ?? {};

  // Accumulate volume from all prior weeks (mingguKe < targetWeek)
  const priorVolumeMap = new Map<string, number>();
  let hasAnyOpnameEntries = Object.keys(currentEntries).length > 0;

  for (const rep of reportsAsc) {
    if (rep.mingguKe >= targetWeek) continue;
    const entries = rep.opnameItems;
    if (!entries) continue;
    for (const [itemId, entry] of Object.entries(entries)) {
      const vol = Number(entry?.volMingguIni) || 0;
      if (vol > 0) {
        hasAnyOpnameEntries = true;
        priorVolumeMap.set(itemId, (priorVolumeMap.get(itemId) ?? 0) + vol);
      }
    }
  }

  let grandTotalBobot = 0;
  let totalProgSdLalu = 0;
  let totalProgMingguIni = 0;
  let totalProgSdIni = 0;

  const groups: OpnameComputedGroup[] = categoryOrder.map((kategori, gIdx) => {
    const items = categoryMap.get(kategori) ?? [];
    let subtotalHarga = 0;
    let subtotalBobot = 0;
    let subtotalProgSdLalu = 0;
    let subtotalProgMingguIni = 0;
    let subtotalProgSdIni = 0;

    const rows: OpnameComputedRow[] = items.map((item, idx) => {
      const volKontrak = Math.max(0, item.volume);
      const jumlahHarga = volKontrak * Math.max(0, item.hargaSatuan);
      const bobotPct =
        item.bobotOverride != null && Number.isFinite(item.bobotOverride)
          ? item.bobotOverride
          : grandTotalHarga > 0
            ? (jumlahHarga / grandTotalHarga) * 100
            : 0;

      const volSdLalu = priorVolumeMap.get(item.id) ?? 0;
      const entry = currentEntries[item.id];
      const volMingguIni = Math.max(0, Number(entry?.volMingguIni) || 0);
      const volSdIni = volSdLalu + volMingguIni;

      const tahapPct = volKontrak > 0 ? (volSdIni / volKontrak) * 100 : 0;
      const progSdLalu = volKontrak > 0 ? (volSdLalu / volKontrak) * bobotPct : 0;
      const progMingguIni = volKontrak > 0 ? (volMingguIni / volKontrak) * bobotPct : 0;
      const progSdIni = volKontrak > 0 ? (volSdIni / volKontrak) * bobotPct : 0;

      subtotalHarga += jumlahHarga;
      subtotalBobot += bobotPct;
      subtotalProgSdLalu += progSdLalu;
      subtotalProgMingguIni += progMingguIni;
      subtotalProgSdIni += progSdIni;

      return {
        item,
        nomor: idx + 1,
        jumlahHarga,
        bobotPct,
        volSdLalu,
        volMingguIni,
        volSdIni,
        tahapPct,
        progSdLalu,
        progMingguIni,
        progSdIni,
        keterangan: entry?.keterangan ?? '',
        isOverVolume: volKontrak > 0 && volSdIni > volKontrak + 0.0001,
      };
    });

    grandTotalBobot += subtotalBobot;
    totalProgSdLalu += subtotalProgSdLalu;
    totalProgMingguIni += subtotalProgMingguIni;
    totalProgSdIni += subtotalProgSdIni;

    return {
      roman: toRoman(gIdx + 1),
      kategori,
      rows,
      subtotalHarga,
      subtotalBobot,
      subtotalProgSdLalu,
      subtotalProgMingguIni,
      subtotalProgSdIni,
    };
  });

  const plannedPct = targetReport?.plannedPct ?? 0;
  const effectiveActual = hasAnyOpnameEntries ? totalProgSdIni : (targetReport?.actualPct ?? 0);
  const deviationPct = effectiveActual - plannedPct;

  return {
    groups,
    grandTotalHarga,
    grandTotalBobot,
    totalProgSdLalu,
    totalProgMingguIni,
    totalProgSdIni,
    plannedPct,
    deviationPct,
    hasAnyOpnameEntries,
  };
}

function buildWeekWorksheet(
  report: ProgressReport,
  comp: WeekOpnameComputation,
  project?: Project,
): XLSX.WorkSheet {
  const meta = report.opnameMeta ?? {};
  const durasi =
    meta.durasiHari && meta.durasiHari > 0
      ? meta.durasiHari
      : calcDurationDays(project?.startDate, project?.endDate);

  const wsData: (string | number)[][] = [
    [`LAPORAN KEMAJUAN PEKERJAAN MINGGU KE - ${report.mingguKe}`],
    [],
    [
      'NAMA PEKERJAAN',
      '',
      `: ${project?.nama || 'Proyek CV Kurnia Agung Sentosa'}`,
      '',
      '',
      '',
      '',
      'TANGGAL',
      '',
      `: ${report.periode || formatWeekPeriod(meta.tanggalMulai, meta.tanggalSelesai) || '-'}`,
    ],
    [
      'LOKASI PEKERJAAN',
      '',
      `: ${project?.lokasi || '-'}`,
      '',
      '',
      '',
      '',
      'DURASI PEKERJAAN',
      '',
      `: ${durasi > 0 ? `${durasi} Hari Kalender` : '-'}`,
    ],
    [
      'KONTRAKTOR',
      '',
      ': CV Kurnia Agung Sentosa',
      '',
      '',
      '',
      '',
      'NO. OK / KONTRAK',
      '',
      `: ${meta.noOk || project?.kode || '-'}`,
    ],
    [
      'KLIEN / OWNER',
      '',
      `: ${project?.klien || '-'}`,
      '',
      '',
      '',
      '',
      'TANGGAL OK',
      '',
      `: ${meta.tanggalOk ? formatLongDateID(meta.tanggalOk) : '-'}`,
    ],
    [],
    [
      'NO.',
      'URAIAN PEKERJAAN',
      'VOLUME',
      'SATUAN',
      'JUMLAH HARGA (Rp.)',
      'BOBOT (%)',
      'VOLUME',
      '',
      '',
      'Tahap Penyelesaian (%)',
      'PROGRES PEKERJAAN (%)',
      '',
      '',
      'KETERANGAN',
    ],
    [
      '',
      '',
      '',
      '',
      '',
      '',
      's/d minggu lalu',
      'minggu ini',
      's/d minggu ini',
      '',
      's/d minggu lalu',
      'minggu ini',
      's/d minggu ini',
      '',
    ],
  ];

  const merges: XLSX.Range[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 13 } },
    { s: { r: 7, c: 0 }, e: { r: 8, c: 0 } },
    { s: { r: 7, c: 1 }, e: { r: 8, c: 1 } },
    { s: { r: 7, c: 2 }, e: { r: 8, c: 2 } },
    { s: { r: 7, c: 3 }, e: { r: 8, c: 3 } },
    { s: { r: 7, c: 4 }, e: { r: 8, c: 4 } },
    { s: { r: 7, c: 5 }, e: { r: 8, c: 5 } },
    { s: { r: 7, c: 6 }, e: { r: 7, c: 8 } },
    { s: { r: 7, c: 9 }, e: { r: 8, c: 9 } },
    { s: { r: 7, c: 10 }, e: { r: 7, c: 12 } },
    { s: { r: 7, c: 13 }, e: { r: 8, c: 13 } },
  ];

  for (const group of comp.groups) {
    wsData.push([
      group.roman,
      group.kategori.toUpperCase(),
      '',
      '',
      Math.round(group.subtotalHarga),
      Number(group.subtotalBobot.toFixed(2)),
      '',
      '',
      '',
      '',
      Number(group.subtotalProgSdLalu.toFixed(2)),
      Number(group.subtotalProgMingguIni.toFixed(2)),
      Number(group.subtotalProgSdIni.toFixed(2)),
      '',
    ]);

    for (const row of group.rows) {
      wsData.push([
        row.nomor,
        row.item.uraian,
        Number(row.item.volume.toFixed(2)),
        row.item.satuan,
        Math.round(row.jumlahHarga),
        Number(row.bobotPct.toFixed(2)),
        row.volSdLalu > 0 ? Number(row.volSdLalu.toFixed(2)) : '-',
        row.volMingguIni > 0 ? Number(row.volMingguIni.toFixed(2)) : '-',
        row.volSdIni > 0 ? Number(row.volSdIni.toFixed(2)) : '-',
        row.tahapPct > 0 ? Number(row.tahapPct.toFixed(2)) : '-',
        row.progSdLalu > 0 ? Number(row.progSdLalu.toFixed(2)) : '-',
        row.progMingguIni > 0 ? Number(row.progMingguIni.toFixed(2)) : '-',
        row.progSdIni > 0 ? Number(row.progSdIni.toFixed(2)) : '-',
        row.keterangan,
      ]);
    }
  }

  wsData.push([
    '',
    'JUMLAH',
    '',
    '',
    Math.round(comp.grandTotalHarga),
    Number(comp.grandTotalBobot.toFixed(2)),
    '',
    '',
    '',
    '',
    Number(comp.totalProgSdLalu.toFixed(2)),
    Number(comp.totalProgMingguIni.toFixed(2)),
    Number(comp.totalProgSdIni.toFixed(2)),
    '',
  ]);

  const realisasi = comp.hasAnyOpnameEntries ? comp.totalProgSdIni : report.actualPct;
  const deviasi = realisasi - comp.plannedPct;

  wsData.push([]);
  wsData.push(['', 'Rencana Komulatif Progres s/d Minggu ini', '', '=', Number(comp.plannedPct.toFixed(2)), '%']);
  wsData.push(['', 'Realisasi Komulatif Progres s/d Minggu ini', '', '=', Number(realisasi.toFixed(2)), '%']);
  wsData.push(['', 'Deviasi (Positif / Negatif)', '', '=', Number(deviasi.toFixed(2)), '%']);
  wsData.push([]);
  wsData.push(['', 'Dibuat Oleh:', '', '', '', '', '', '', '', '', 'Disetujui Oleh:']);
  wsData.push([]);
  wsData.push([]);
  wsData.push(['', meta.dibuatOleh || report.pelapor || '-', '', '', '', '', '', '', '', '', meta.disetujuiOleh || '-']);

  const ws = XLSX.utils.aoa_to_sheet(wsData);
  ws['!merges'] = merges;
  ws['!cols'] = [
    { wch: 6 },
    { wch: 48 },
    { wch: 10 },
    { wch: 9 },
    { wch: 18 },
    { wch: 10 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 13 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 24 },
  ];
  return ws;
}

export function exportOpnameWorkbookXlsx(
  rabItems: RabItem[],
  reportsAsc: ProgressReport[],
  project?: Project,
): void {
  const wb = XLSX.utils.book_new();

  for (const rep of reportsAsc) {
    const comp = computeWeekOpname(rabItems, reportsAsc, rep);
    const sheetName = `W${rep.mingguKe}`.slice(0, 31);
    const ws = buildWeekWorksheet(rep, comp, project);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  }

  // Add RAB summary sheet just like the user's Excel workbook
  const latestComp = computeWeekOpname(
    rabItems,
    reportsAsc,
    reportsAsc[reportsAsc.length - 1] ?? null,
  );
  const rabRows: (string | number)[][] = [
    ['REKAPITULASI RENCANA ANGGARAN BIAYA (RAB) & BOBOT'],
    [`Proyek: ${project?.nama || 'CV Kurnia Agung Sentosa'}`],
    [],
    ['NO.', 'URAIAN PEKERJAAN', 'VOLUME', 'SATUAN', 'HARGA SATUAN (Rp.)', 'JUMLAH HARGA (Rp.)', 'BOBOT (%)'],
  ];
  for (const group of latestComp.groups) {
    rabRows.push([
      group.roman,
      group.kategori.toUpperCase(),
      '',
      '',
      '',
      Math.round(group.subtotalHarga),
      Number(group.subtotalBobot.toFixed(2)),
    ]);
    for (const row of group.rows) {
      rabRows.push([
        row.nomor,
        row.item.uraian,
        Number(row.item.volume.toFixed(2)),
        row.item.satuan,
        Math.round(row.item.hargaSatuan),
        Math.round(row.jumlahHarga),
        Number(row.bobotPct.toFixed(2)),
      ]);
    }
  }
  rabRows.push([
    '',
    'JUMLAH TOTAL',
    '',
    '',
    '',
    Math.round(latestComp.grandTotalHarga),
    Number(latestComp.grandTotalBobot.toFixed(2)),
  ]);

  const wsRab = XLSX.utils.aoa_to_sheet(rabRows);
  wsRab['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 6 } },
  ];
  wsRab['!cols'] = [
    { wch: 6 },
    { wch: 52 },
    { wch: 11 },
    { wch: 10 },
    { wch: 18 },
    { wch: 20 },
    { wch: 11 },
  ];
  XLSX.utils.book_append_sheet(wb, wsRab, 'RAB');

  const safeProject = (project?.kode || 'Proyek').replace(/[^a-zA-Z0-9_-]/g, '_');
  const lastWeek = reportsAsc[reportsAsc.length - 1]?.mingguKe ?? 1;
  XLSX.writeFile(wb, `Laporan-Kemajuan-${safeProject}-W1-W${lastWeek}.xlsx`);
}
