import * as XLSX from 'xlsx';
import { PriceDatabaseItem, RabItem, WorkCategory } from '../types';

export interface ParsedWorkbookSheet {
  name: string;
  rows: string[][];
  headerRowIndex: number;
  headers: string[];
}

export interface ColumnMapping {
  kode: number; // -1 means auto-generate
  nomor: number; // -1 means auto-number
  uraian: number;
  satuan: number; // -1 means infer or fallback 'ls'
  hargaSatuan: number;
  kategori: number; // -1 means infer from uraian
}

export function parseRupiahLike(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.round(Math.abs(raw));
  }
  const str = String(raw ?? '').trim();
  if (!str) return 0;
  // Remove currency symbols and spaces
  let cleaned = str.replace(/[RpIDR\s]/gi, '');
  // Handle formats like 1.502.300,50 or 1,502,300.50 or 79.600
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');
  if (hasComma && hasDot) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      // Indonesian format: 1.502.300,50
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // US format: 1,502,300.50
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasDot) {
    const parts = cleaned.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
      // Thousands separator
      cleaned = cleaned.replace(/\./g, '');
    }
  } else if (hasComma) {
    const parts = cleaned.split(',');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
      cleaned = cleaned.replace(/,/g, '');
    } else {
      cleaned = cleaned.replace(',', '.');
    }
  }
  const num = Number(cleaned.replace(/[^0-9.-]/g, ''));
  return Number.isFinite(num) ? Math.round(Math.abs(num)) : 0;
}

export function inferCategory(text: string): WorkCategory {
  const lower = text.toLowerCase();
  if (
    /beton|cor|pondasi|footplat|kolom|balok|sloof|besi|baja|tulangan|galian|urugan|tiang|pile|bekisting|pembesian|wiremesh/.test(
      lower,
    )
  ) {
    return 'Struktur';
  }
  if (
    /listrik|lampu|kabel|panel|stop kontak|saklar|plumbing|pipa|air bersih|air kotor|sanitair|kloset|wastafel|ac\b|exhaust|ventilasi|hydrant|sprinkler|mep|cctv/.test(
      lower,
    )
  ) {
    return 'MEP';
  }
  if (
    /dinding|bata|plester|aci|cat|keramik|granit|plafon|gypsum|pintu|jendela|kusen|kaca|atap|genteng|partisi|wallpaper|lantai/.test(
      lower,
    )
  ) {
    return 'Arsitektur';
  }
  return 'Pekerjaan Lain';
}

export function inferUnitFromText(text: string): string {
  const patterns: [RegExp, string][] = [
    [/\b1\s*m\s*['’′´]/i, "m'"],
    [/\b1\s*m\s*(?:2|²)\b/i, 'm²'],
    [/\b1\s*m\s*(?:3|³)\b/i, 'm³'],
    [/\b1\s*m1\b/i, 'm¹'],
    [/\b1\s*buah\b|\b1\s*bh\b/i, 'bh'],
    [/\b1\s*unit\b/i, 'unit'],
    [/\b1\s*titik\b|\b1\s*ttk\b/i, 'titik'],
    [/\b1\s*kg\b/i, 'kg'],
    [/\b1\s*ton\b/i, 'ton'],
    [/\b1\s*set\b/i, 'set'],
    [/\b1\s*ls\b|\blumpsum\b/i, 'ls'],
    [/\b1\s*zak\b/i, 'zak'],
    [/\b1\s*btg\b|\b1\s*batang\b/i, 'btg'],
    [/\b1\s*lbr\b|\b1\s*lembar\b/i, 'lbr'],
  ];
  for (const [re, unit] of patterns) {
    if (re.test(text)) return unit;
  }
  return 'ls';
}

function normalizeHeader(h: string): string {
  return String(h ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectHeaderRowIndex(rows: string[][]): number {
  const keywords = ['uraian', 'pekerjaan', 'harga', 'satuan', 'kode', 'nama', 'unit', 'deskripsi', 'item'];
  let bestIdx = 0;
  let bestScore = -1;
  const limit = Math.min(rows.length, 20);
  for (let i = 0; i < limit; i++) {
    const row = rows[i] ?? [];
    const nonEmpty = row.filter((c) => String(c ?? '').trim() !== '').length;
    if (nonEmpty < 2) continue;
    let score = 0;
    row.forEach((cell) => {
      const norm = normalizeHeader(String(cell ?? ''));
      if (keywords.some((k) => norm.includes(k))) score += 2;
    });
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function autoDetectMapping(headers: string[]): ColumnMapping {
  const norm = headers.map(normalizeHeader);
  const findCol = (patterns: RegExp[], exclude: number[] = []): number => {
    for (const pat of patterns) {
      const idx = norm.findIndex((h, i) => !exclude.includes(i) && pat.test(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const kode = findCol([/\bkode\b/, /\bcode\b/, /\bkd\b/, /\bid item\b/]);
  const nomor = findCol([/^no$/, /^nomor$/, /^no\s/, /\burut\b/], [kode]);
  const uraian = findCol(
    [/uraian/, /jenis pekerjaan/, /nama pekerjaan/, /pekerjaan/, /deskripsi/, /description/, /nama item/, /\bitem\b/, /\bnama\b/],
    [kode, nomor],
  );
  const satuan = findCol([/^sat$/, /satuan/, /\bunit\b/, /\buom\b/], [kode, nomor, uraian]);
  const hargaSatuan = findCol(
    [/harga satuan/, /unit price/, /harga kontrak/, /\bharga\b/, /tarif/, /\bbiaya\b/, /jumlah harga/, /total harga/, /\bnilai\b/],
    [kode, nomor, uraian, satuan],
  );
  const kategori = findCol([/kategori/, /divisi/, /kelompok/, /group/, /seksi/], [kode, nomor, uraian, satuan, hargaSatuan]);

  return {
    kode,
    nomor,
    uraian: uraian !== -1 ? uraian : Math.min(1, Math.max(0, headers.length - 1)),
    satuan,
    hargaSatuan: hargaSatuan !== -1 ? hargaSatuan : Math.max(0, headers.length - 1),
    kategori,
  };
}

export async function readExcelWorkbook(file: File): Promise<ParsedWorkbookSheet[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      raw: true,
    });
    const rows: string[][] = rawRows.map((r) =>
      (Array.isArray(r) ? r : []).map((cell) => {
        if (typeof cell === 'number') return String(cell);
        return String(cell ?? '').trim();
      }),
    );
    const headerRowIndex = detectHeaderRowIndex(rows);
    const headerRow = rows[headerRowIndex] ?? [];
    const maxCols = Math.max(
      headerRow.length,
      ...rows.slice(headerRowIndex, headerRowIndex + 15).map((r) => r.length),
      0,
    );
    const headers = Array.from({ length: maxCols }, (_, i) => {
      const label = String(headerRow[i] ?? '').trim();
      return label || `Kolom ${XLSX.utils.encode_col(i)}`;
    });
    return { name, rows, headerRowIndex, headers };
  });
}

export function buildDatabaseItemsFromSheet(
  sheet: ParsedWorkbookSheet,
  mapping: ColumnMapping,
  sourceName: string,
): PriceDatabaseItem[] {
  const result: PriceDatabaseItem[] = [];
  let seq = 1;

  for (let r = sheet.headerRowIndex + 1; r < sheet.rows.length; r++) {
    const row = sheet.rows[r] ?? [];
    const uraian = String(row[mapping.uraian] ?? '').trim();
    const rawHarga = mapping.hargaSatuan >= 0 ? row[mapping.hargaSatuan] : '';
    const harga = parseRupiahLike(rawHarga);

    // Skip empty or section header rows without description or price
    if (!uraian || uraian.length < 2) continue;
    if (harga <= 0 && !String(rawHarga ?? '').match(/^0$/)) continue;

    const rawKode = mapping.kode >= 0 ? String(row[mapping.kode] ?? '').trim() : '';
    const kode = rawKode || `DUP-${String(seq).padStart(4, '0')}`;

    const rawNo = mapping.nomor >= 0 ? Number(String(row[mapping.nomor] ?? '').replace(/\D/g, '')) : 0;
    const nomor = rawNo > 0 ? rawNo : seq;

    const rawSatuan = mapping.satuan >= 0 ? String(row[mapping.satuan] ?? '').trim() : '';
    const satuan = rawSatuan || inferUnitFromText(uraian);

    const rawKat = mapping.kategori >= 0 ? String(row[mapping.kategori] ?? '').trim() : '';
    let kategori: WorkCategory;
    if (['Struktur', 'Arsitektur', 'MEP', 'Pekerjaan Lain'].includes(rawKat)) {
      kategori = rawKat as WorkCategory;
    } else {
      kategori = inferCategory(uraian);
    }

    result.push({
      id: `DB-${Date.now()}-${seq}`,
      nomor,
      kode,
      uraian,
      satuan,
      hargaSatuan: harga,
      kategori,
      sumber: sourceName,
    });
    seq++;
  }

  return result;
}

export function downloadPriceDatabaseTemplate(): void {
  const data = [
    {
      No: 1,
      Kode: 'DUP-0001',
      'Uraian Pekerjaan': "Pengukuran dan pemasangan 1 m' Bouwplank",
      Satuan: "m'",
      'Harga Satuan': 79600,
      Kategori: 'Pekerjaan Lain',
    },
    {
      No: 2,
      Kode: 'DUP-0002',
      'Uraian Pekerjaan': 'Pembuatan 1 m2 Gudang Semen dan Peralatan',
      Satuan: 'm²',
      'Harga Satuan': 1502300,
      Kategori: 'Pekerjaan Lain',
    },
    {
      No: 3,
      Kode: 'DUP-0003',
      'Uraian Pekerjaan': 'Pekerjaan Cor Beton Mutu K-300 (Ready Mix)',
      Satuan: 'm³',
      'Harga Satuan': 2850000,
      Kategori: 'Struktur',
    },
    {
      No: 4,
      Kode: 'DUP-0004',
      'Uraian Pekerjaan': 'Pasangan Dinding Bata Ringan + Plester Aci',
      Satuan: 'm²',
      'Harga Satuan': 168000,
      Kategori: 'Arsitektur',
    },
    {
      No: 5,
      Kode: 'DUP-0005',
      'Uraian Pekerjaan': 'Instalasi Titik Lampu Kabel NYM 3x2.5 mm2',
      Satuan: 'titik',
      'Harga Satuan': 425000,
      Kategori: 'MEP',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(data);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 14 },
    { wch: 48 },
    { wch: 10 },
    { wch: 16 },
    { wch: 18 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Daftar Harga Kontrak');
  XLSX.writeFile(wb, 'Template-Database-Harga-Kontrak.xlsx');
}

export interface RabColumnMapping {
  kode: number; // -1 means auto-generate
  uraian: number;
  kategori: number; // -1 means defaultCategory or inferCategory
  volume: number; // -1 means default 1
  satuan: number; // -1 means infer from uraian
  hargaSatuan: number; // -1 means 0
  catatan: number; // -1 means none
}

export function parseDecimalNumber(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.abs(raw);
  }
  const str = String(raw ?? '').trim();
  if (!str) return 0;
  let cleaned = str.replace(/\s/g, '');
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');
  if (hasComma && hasDot) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = cleaned.split(',');
    if (parts.length > 2) {
      cleaned = cleaned.replace(/,/g, '');
    } else {
      cleaned = cleaned.replace(',', '.');
    }
  } else if (hasDot) {
    const parts = cleaned.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0] !== '0')) {
      cleaned = cleaned.replace(/\./g, '');
    }
  }
  const num = Number(cleaned.replace(/[^0-9.-]/g, ''));
  return Number.isFinite(num) ? Math.abs(num) : 0;
}

export function rebuildSheetHeaders(
  sheet: ParsedWorkbookSheet,
  headerRowIndex: number,
): ParsedWorkbookSheet {
  const safeIdx = Math.max(0, Math.min(headerRowIndex, Math.max(0, sheet.rows.length - 1)));
  const headerRow = sheet.rows[safeIdx] ?? [];
  const maxCols = Math.max(
    headerRow.length,
    ...sheet.rows.slice(safeIdx, safeIdx + 15).map((r) => r.length),
    0,
  );
  const headers = Array.from({ length: maxCols }, (_, i) => {
    const label = String(headerRow[i] ?? '').trim();
    return label || `Kolom ${XLSX.utils.encode_col(i)}`;
  });
  return { ...sheet, headerRowIndex: safeIdx, headers };
}

export function autoDetectRabMapping(headers: string[]): RabColumnMapping {
  const norm = headers.map(normalizeHeader);
  const findCol = (patterns: RegExp[], exclude: number[] = []): number => {
    for (const pat of patterns) {
      const idx = norm.findIndex((h, i) => !exclude.includes(i) && pat.test(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const kode = findCol([/\bkode\b/, /\bcode\b/, /\bkd\b/, /\bid item\b/, /^no$/]);
  const uraian = findCol(
    [/uraian/, /jenis pekerjaan/, /nama pekerjaan/, /pekerjaan/, /deskripsi/, /description/, /nama item/, /\bitem\b/, /\bnama\b/],
    [kode],
  );
  const kategori = findCol([/kategori/, /divisi/, /kelompok/, /group/, /seksi/], [kode, uraian]);
  const volume = findCol([/\bvolume\b/, /\bvol\b/, /\bqty\b/, /\bkuantitas\b/, /\bjumlah\b(?!.*harga)/], [kode, uraian, kategori]);
  const satuan = findCol([/^sat$/, /satuan/, /\bunit\b/, /\buom\b/], [kode, uraian, kategori, volume]);
  const hargaSatuan = findCol(
    [/harga satuan/, /unit price/, /harga kontrak/, /hsp/, /\bharga\b/, /tarif/, /\bbiaya\b/],
    [kode, uraian, kategori, volume, satuan],
  );
  const catatan = findCol([/catatan/, /keterangan/, /\bket\b/, /spesifikasi/, /note/, /remark/], [kode, uraian, kategori, volume, satuan, hargaSatuan]);

  return {
    kode,
    uraian: uraian !== -1 ? uraian : Math.min(1, Math.max(0, headers.length - 1)),
    kategori,
    volume,
    satuan,
    hargaSatuan,
    catatan,
  };
}

const SKIP_SUMMARY_RE = /^(total|sub\s*total|subtotal|jumlah|jumlah\s+total|grand\s+total|ppn|pajak|dibulatkan|terbilang|rekapitulasi)\b/i;

export function buildRabItemsFromSheet(
  sheet: ParsedWorkbookSheet,
  mapping: RabColumnMapping,
  defaultCategory: 'AUTO' | WorkCategory,
  startIndex = 1,
): RabItem[] {
  const result: RabItem[] = [];
  let seq = startIndex;

  for (let r = sheet.headerRowIndex + 1; r < sheet.rows.length; r++) {
    const row = sheet.rows[r] ?? [];
    const uraian = String(row[mapping.uraian] ?? '').trim();
    if (!uraian || uraian.length < 2) continue;
    if (SKIP_SUMMARY_RE.test(uraian)) continue;

    const rawHarga = mapping.hargaSatuan >= 0 ? row[mapping.hargaSatuan] : '';
    const hargaSatuan = mapping.hargaSatuan >= 0 ? parseRupiahLike(rawHarga) : 0;

    const rawVol = mapping.volume >= 0 ? row[mapping.volume] : '';
    const parsedVol = mapping.volume >= 0 ? parseDecimalNumber(rawVol) : 1;

    // Skip section heading rows that have neither volume nor unit price
    const hasVolValue = String(rawVol ?? '').trim() !== '';
    const hasHargaValue = String(rawHarga ?? '').trim() !== '';
    if (mapping.hargaSatuan >= 0 && mapping.volume >= 0 && !hasVolValue && !hasHargaValue) {
      continue;
    }
    if (hargaSatuan <= 0 && parsedVol <= 0) {
      continue;
    }

    const rawKode = mapping.kode >= 0 ? String(row[mapping.kode] ?? '').trim() : '';
    const kode = rawKode || `ITM-${String(seq).padStart(3, '0')}`;

    const rawSatuan = mapping.satuan >= 0 ? String(row[mapping.satuan] ?? '').trim() : '';
    const satuan = rawSatuan || inferUnitFromText(uraian);

    const rawKat = mapping.kategori >= 0 ? String(row[mapping.kategori] ?? '').trim() : '';
    const kategori: WorkCategory =
      rawKat || (defaultCategory === 'AUTO' ? inferCategory(uraian) : defaultCategory);

    const rawCatatan = mapping.catatan >= 0 ? String(row[mapping.catatan] ?? '').trim() : '';

    result.push({
      id: `RAB-${Date.now()}-${seq}`,
      kode,
      uraian,
      kategori,
      satuan,
      volume: hasVolValue ? parsedVol : mapping.volume < 0 ? 1 : 0,
      hargaSatuan,
      catatan: rawCatatan || undefined,
    });
    seq++;
  }

  return result;
}

export function downloadRabExcelTemplate(): void {
  const data = [
    {
      Kode: 'ITM-001',
      'Uraian Pekerjaan': 'Pekerjaan Galian Tanah Pondasi',
      Kategori: 'Struktur',
      Volume: 45.5,
      Satuan: 'm³',
      'Harga Satuan': 95000,
      Catatan: 'Sesuai gambar STR-01',
    },
    {
      Kode: 'ITM-002',
      'Uraian Pekerjaan': 'Pekerjaan Cor Beton K-300 (Ready Mix)',
      Kategori: 'Struktur',
      Volume: 120,
      Satuan: 'm³',
      'Harga Satuan': 1250000,
      Catatan: '',
    },
    {
      Kode: 'ITM-003',
      'Uraian Pekerjaan': 'Pasangan Dinding Bata Ringan + Plester Aci',
      Kategori: 'Arsitektur',
      Volume: 280.25,
      Satuan: 'm²',
      'Harga Satuan': 168000,
      Catatan: '',
    },
    {
      Kode: 'ITM-004',
      'Uraian Pekerjaan': 'Instalasi Titik Lampu Kabel NYM 3x2.5 mm²',
      Kategori: 'MEP',
      Volume: 36,
      Satuan: 'titik',
      'Harga Satuan': 425000,
      Catatan: '',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(data);
  ws['!cols'] = [
    { wch: 12 },
    { wch: 44 },
    { wch: 16 },
    { wch: 10 },
    { wch: 10 },
    { wch: 16 },
    { wch: 24 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'RAB');
  XLSX.writeFile(wb, 'Template-Impor-RAB.xlsx');
}
