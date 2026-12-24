import { jsPDF } from 'jspdf';
import autoTable, { RowInput } from 'jspdf-autotable';
import {
  ProgressDocPhoto,
  ProgressOpnameMeta,
  ProgressReport,
  Project,
} from '../types';
import { formatDateID, formatNumberID, formatPercentID } from './format';
import { computeWeekOpname, formatLongDateID, formatWeekPeriod } from './opnameExcel';

type JsPdfWithAutoTable = jsPDF & {
  lastAutoTable?: {
    finalY: number;
  };
};

function getLastY(doc: jsPDF, fallback: number): number {
  return (doc as JsPdfWithAutoTable).lastAutoTable?.finalY ?? fallback;
}

function safeFileSlug(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'dokumen';
}

function printedDateText(): string {
  return new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

async function normalizeImageForPdf(
  src: string,
): Promise<{ dataUrl: string; format: 'JPEG' | 'PNG' } | null> {
  if (!src) return null;
  if (src.startsWith('data:image/jpeg') || src.startsWith('data:image/jpg')) {
    return { dataUrl: src, format: 'JPEG' };
  }
  if (src.startsWith('data:image/png')) {
    return { dataUrl: src, format: 'PNG' };
  }

  return new Promise((resolve) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 2000);
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 800;
        canvas.height = img.naturalHeight || 600;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.85), format: 'JPEG' });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function addPageNumbers(doc: jsPDF, footerLeft: string) {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const dateLabel = `Dicetak pada ${printedDateText()}`;

  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(10, pageHeight - 10, pageWidth - 10, pageHeight - 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(footerLeft, 10, pageHeight - 6);
    doc.text(`${dateLabel}  ·  Hal. ${i}/${totalPages}`, pageWidth - 10, pageHeight - 6, {
      align: 'right',
    });
  }
}

async function appendPhotosSection(
  doc: jsPDF,
  title: string,
  subtitle: string,
  photos: { photo: ProgressDocPhoto; mingguKe: number; pelapor?: string }[],
  startOnNewPage: boolean,
) {
  if (photos.length === 0) return;
  if (startOnNewPage) {
    doc.addPage('a4', 'portrait');
  }

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const colGap = 8;
  const cardWidth = (pageWidth - marginX * 2 - colGap) / 2;
  const imgHeight = cardWidth * 0.68;
  const cardHeight = imgHeight + 21;

  const drawHeader = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(180, 83, 9);
    doc.text('CV KURNIA AGUNG SENTOSA', marginX, 12);
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(title.toUpperCase(), marginX, 18);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(subtitle, marginX, 23);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.5);
    doc.line(marginX, 25.5, pageWidth - marginX, 25.5);
  };

  drawHeader();
  let cursorY = 31;

  for (let i = 0; i < photos.length; i += 2) {
    if (cursorY + cardHeight > pageHeight - 15) {
      doc.addPage('a4', 'portrait');
      drawHeader();
      cursorY = 31;
    }

    for (let col = 0; col < 2; col += 1) {
      const entry = photos[i + col];
      if (!entry) break;
      const { photo, mingguKe, pelapor } = entry;
      const x = marginX + col * (cardWidth + colGap);

      // Card border
      doc.setDrawColor(30, 41, 59);
      doc.setLineWidth(0.25);
      doc.rect(x, cursorY, cardWidth, cardHeight);

      // Image frame
      doc.setFillColor(248, 250, 252);
      doc.rect(x, cursorY, cardWidth, imgHeight, 'F');
      const normalized = await normalizeImageForPdf(photo.dataUrl);
      if (normalized) {
        try {
          doc.addImage(
            normalized.dataUrl,
            normalized.format,
            x + 0.5,
            cursorY + 0.5,
            cardWidth - 1,
            imgHeight - 1,
            undefined,
            'FAST',
          );
        } catch {
          doc.setFontSize(8);
          doc.setTextColor(100, 116, 139);
          doc.text('Gambar tidak dapat dimuat', x + cardWidth / 2, cursorY + imgHeight / 2, {
            align: 'center',
          });
        }
      }

      doc.setDrawColor(203, 213, 225);
      doc.line(x, cursorY + imgHeight, x + cardWidth, cursorY + imgHeight);

      // Text captions
      const tx = x + 3;
      const maxTextW = cardWidth - 6;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(71, 85, 105);
      doc.text(
        `Minggu ke-${mingguKe} · ${formatDateID(photo.tanggal)} · ${photo.tahap}`,
        tx,
        cursorY + imgHeight + 4.5,
        { maxWidth: maxTextW },
      );

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text(photo.judul || 'Dokumentasi', tx, cursorY + imgHeight + 9, {
        maxWidth: maxTextW,
      });

      const subParts = [
        photo.keterangan ? photo.keterangan.replace(/\n+/g, ' ').slice(0, 72) : '',
        photo.lokasi || photo.kategori || pelapor ? [photo.kategori, photo.lokasi].filter(Boolean).join(' · ') : '',
      ].filter(Boolean);
      if (subParts.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(51, 65, 85);
        const lines = doc.splitTextToSize(subParts.join(' — '), maxTextW) as string[];
        doc.text(lines.slice(0, 2), tx, cursorY + imgHeight + 13.5);
      }
    }

    cursorY += cardHeight + 6;
  }
}

export function downloadRabPdf({
  project,
  groups,
  computation,
  totalItemsCount,
}: {
  project?: Project;
  groups: ReturnType<typeof computeWeekOpname>['groups'];
  computation: ReturnType<typeof computeWeekOpname>;
  totalItemsCount: number;
}): string {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(180, 83, 9);
  doc.text('CV KURNIA AGUNG SENTOSA', pageWidth / 2, 11, { align: 'center' });

  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('REKAPITULASI RENCANA ANGGARAN BIAYA (RAB) & BOBOT', pageWidth / 2, 17, {
    align: 'center',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `${project?.nama || 'CV Kurnia Agung Sentosa'}${project?.lokasi ? ` · ${project.lokasi}` : ''} · ${totalItemsCount} item · ${computation.groups.length} divisi`,
    pageWidth / 2,
    22,
    { align: 'center' },
  );

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.line(10, 24.5, pageWidth - 10, 24.5);

  const bodyRows: RowInput[] = [];
  for (const group of groups) {
    bodyRows.push([
      { content: group.roman, styles: { halign: 'center', fontStyle: 'bold', fillColor: [226, 232, 240] } },
      { content: group.kategori.toUpperCase(), colSpan: 4, styles: { fontStyle: 'bold', fillColor: [226, 232, 240] } },
      { content: formatNumberID(group.subtotalHarga, 2), styles: { halign: 'right', fontStyle: 'bold', fillColor: [226, 232, 240] } },
      { content: formatNumberID(group.subtotalBobot, 2), styles: { halign: 'right', fontStyle: 'bold', fillColor: [226, 232, 240] } },
    ]);
    for (const row of group.rows) {
      bodyRows.push([
        row.nomor,
        row.item.uraian,
        formatNumberID(row.item.volume, 2),
        row.item.satuan,
        formatNumberID(row.item.hargaSatuan, 2),
        formatNumberID(row.jumlahHarga, 2),
        formatNumberID(row.bobotPct, 2),
      ]);
    }
  }

  bodyRows.push([
    { content: '', styles: { fillColor: [241, 245, 249], fontStyle: 'bold' } },
    { content: 'JUMLAH TOTAL', colSpan: 4, styles: { halign: 'center', fillColor: [241, 245, 249], fontStyle: 'bold' } },
    { content: formatNumberID(computation.grandTotalHarga, 2), styles: { halign: 'right', fillColor: [241, 245, 249], fontStyle: 'bold' } },
    { content: formatNumberID(computation.grandTotalBobot, 2), styles: { halign: 'right', fillColor: [241, 245, 249], fontStyle: 'bold' } },
  ]);

  autoTable(doc, {
    startY: 27,
    margin: { left: 10, right: 10, bottom: 14 },
    head: [['NO.', 'URAIAN PEKERJAAN', 'VOLUME', 'SATUAN', 'HARGA SATUAN (Rp.)', 'JUMLAH HARGA (Rp.)', 'BOBOT (%)']],
    body: bodyRows,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.5,
      cellPadding: 1.6,
      textColor: [15, 23, 42],
      lineColor: [30, 41, 59],
      lineWidth: 0.15,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [219, 234, 254],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 12, halign: 'center' },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 24, halign: 'right' },
      3: { cellWidth: 18, halign: 'center' },
      4: { cellWidth: 34, halign: 'right' },
      5: { cellWidth: 36, halign: 'right' },
      6: { cellWidth: 22, halign: 'right' },
    },
  });

  addPageNumbers(doc, 'CV Kurnia Agung Sentosa — Rekapitulasi RAB & Bobot');
  const fileName = `RAB-Bobot-${safeFileSlug(project?.kode || project?.nama || 'KAS')}.pdf`;
  doc.save(fileName);
  return fileName;
}

export async function downloadOpnamePdf({
  project,
  report,
  meta,
  displayDuration,
  groups,
  computation,
  effectiveActualPct,
  effectiveDeviationPct,
}: {
  project?: Project;
  report: ProgressReport;
  meta: ProgressOpnameMeta;
  displayDuration: number;
  groups: ReturnType<typeof computeWeekOpname>['groups'];
  computation: ReturnType<typeof computeWeekOpname>;
  effectiveActualPct: number;
  effectiveDeviationPct: number;
}): Promise<string> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  const periodeText =
    report.periode || formatWeekPeriod(meta.tanggalMulai, meta.tanggalSelesai) || '-';
  const durasiText = displayDuration > 0 ? `${displayDuration} Hari Kalender` : '-';
  const noOkText = meta.noOk || project?.kode || '-';
  const tglOkText = meta.tanggalOk ? formatLongDateID(meta.tanggalOk) : '-';

  // Formal Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(180, 83, 9);
  doc.text('CV KURNIA AGUNG SENTOSA', pageWidth / 2, 10, { align: 'center' });

  doc.setFontSize(12.5);
  doc.setTextColor(15, 23, 42);
  const titleText = `LAPORAN KEMAJUAN PEKERJAAN MINGGU KE - ${report.mingguKe}`;
  doc.text(titleText, pageWidth / 2, 15.5, { align: 'center' });
  const titleW = doc.getTextWidth(titleText);
  doc.setLineWidth(0.35);
  doc.setDrawColor(15, 23, 42);
  doc.line(pageWidth / 2 - titleW / 2, 16.5, pageWidth / 2 + titleW / 2, 16.5);

  // Two-column metadata block
  doc.setFontSize(7.5);
  const leftLabelX = 10;
  const leftValX = 43;
  const rightLabelX = pageWidth / 2 + 10;
  const rightValX = pageWidth / 2 + 43;

  const drawMeta = (lx: number, vx: number, y: number, label: string, val: string) => {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    doc.text(label, lx, y);
    doc.text(':', vx - 2.5, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(val, vx, y, { maxWidth: 100 });
  };

  drawMeta(leftLabelX, leftValX, 22, 'NAMA PEKERJAAN', (project?.nama || 'Proyek CV Kurnia Agung Sentosa').toUpperCase());
  drawMeta(leftLabelX, leftValX, 26, 'LOKASI PEKERJAAN', (project?.lokasi || '-').toUpperCase());
  drawMeta(leftLabelX, leftValX, 30, 'KONTRAKTOR', 'CV Kurnia Agung Sentosa');

  drawMeta(rightLabelX, rightValX, 22, 'TANGGAL', periodeText);
  drawMeta(rightLabelX, rightValX, 26, 'DURASI PEKERJAAN', durasiText);
  drawMeta(rightLabelX, rightValX, 30, 'NO. OK / KONTRAK', noOkText);
  drawMeta(rightLabelX, rightValX, 34, 'TANGGAL OK', tglOkText);

  const head: RowInput[] = [
    [
      { content: 'NO.', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'URAIAN PEKERJAAN', rowSpan: 2, styles: { halign: 'left', valign: 'middle' } },
      { content: 'VOLUME', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'SAT.', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'JUMLAH HARGA\n(Rp.)', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'BOBOT\n(%)', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'VOLUME', colSpan: 3, styles: { halign: 'center' } },
      { content: 'Tahap\nSelesai\n(%)', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'PROGRES PEKERJAAN (%)', colSpan: 3, styles: { halign: 'center' } },
      { content: 'KETERANGAN', rowSpan: 2, styles: { halign: 'left', valign: 'middle' } },
    ],
    [
      { content: 's/d mg\nlalu', styles: { halign: 'center' } },
      { content: 'minggu\nini', styles: { halign: 'center', fillColor: [254, 243, 199] } },
      { content: 's/d mg\nini', styles: { halign: 'center' } },
      { content: 's/d mg\nlalu', styles: { halign: 'center' } },
      { content: 'minggu\nini', styles: { halign: 'center', fillColor: [254, 243, 199] } },
      { content: 's/d mg\nini', styles: { halign: 'center' } },
    ],
  ];

  const bodyRows: RowInput[] = [];
  for (const group of groups) {
    bodyRows.push([
      { content: group.roman, styles: { halign: 'center', fontStyle: 'bold', fillColor: [226, 232, 240] } },
      { content: group.kategori.toUpperCase(), colSpan: 3, styles: { fontStyle: 'bold', fillColor: [226, 232, 240] } },
      { content: formatNumberID(group.subtotalHarga, 2), styles: { halign: 'right', fontStyle: 'bold', fillColor: [226, 232, 240] } },
      { content: formatNumberID(group.subtotalBobot, 2), styles: { halign: 'right', fontStyle: 'bold', fillColor: [226, 232, 240] } },
      { content: '', colSpan: 4, styles: { fillColor: [226, 232, 240] } },
      { content: group.subtotalProgSdLalu > 0 ? formatNumberID(group.subtotalProgSdLalu, 2) : '-', styles: { halign: 'right', fontStyle: 'bold', fillColor: [226, 232, 240] } },
      { content: group.subtotalProgMingguIni > 0 ? formatNumberID(group.subtotalProgMingguIni, 2) : '-', styles: { halign: 'right', fontStyle: 'bold', fillColor: [253, 230, 138] } },
      { content: group.subtotalProgSdIni > 0 ? formatNumberID(group.subtotalProgSdIni, 2) : '-', styles: { halign: 'right', fontStyle: 'bold', fillColor: [226, 232, 240] } },
      { content: '', styles: { fillColor: [226, 232, 240] } },
    ]);

    for (const row of group.rows) {
      bodyRows.push([
        row.nomor,
        row.item.uraian,
        formatNumberID(row.item.volume, 2),
        row.item.satuan,
        formatNumberID(row.jumlahHarga, 2),
        formatNumberID(row.bobotPct, 2),
        row.volSdLalu > 0 ? formatNumberID(row.volSdLalu, 2) : '-',
        {
          content: row.volMingguIni > 0 ? formatNumberID(row.volMingguIni, 2) : '-',
          styles: { halign: 'right', fontStyle: row.volMingguIni > 0 ? 'bold' : 'normal', fillColor: [254, 243, 199] },
        },
        row.volSdIni > 0 ? formatNumberID(row.volSdIni, 2) : '-',
        row.tahapPct > 0 ? formatNumberID(row.tahapPct, 2) : '-',
        row.progSdLalu > 0 ? formatNumberID(row.progSdLalu, 2) : '-',
        {
          content: row.progMingguIni > 0 ? formatNumberID(row.progMingguIni, 2) : '-',
          styles: { halign: 'right', fillColor: [254, 243, 199] },
        },
        {
          content: row.progSdIni > 0 ? formatNumberID(row.progSdIni, 2) : '-',
          styles: { halign: 'right', fontStyle: row.progSdIni > 0 ? 'bold' : 'normal' },
        },
        row.keterangan || '',
      ]);
    }
  }

  bodyRows.push([
    { content: '', styles: { fillColor: [241, 245, 249], fontStyle: 'bold' } },
    { content: 'JUMLAH', styles: { halign: 'center', fillColor: [241, 245, 249], fontStyle: 'bold' } },
    { content: '', styles: { fillColor: [241, 245, 249] } },
    { content: '', styles: { fillColor: [241, 245, 249] } },
    { content: formatNumberID(computation.grandTotalHarga, 2), styles: { halign: 'right', fillColor: [241, 245, 249], fontStyle: 'bold' } },
    { content: formatNumberID(computation.grandTotalBobot, 2), styles: { halign: 'right', fillColor: [241, 245, 249], fontStyle: 'bold' } },
    { content: '', colSpan: 4, styles: { fillColor: [241, 245, 249] } },
    { content: computation.totalProgSdLalu > 0 ? formatNumberID(computation.totalProgSdLalu, 2) : '-', styles: { halign: 'right', fillColor: [241, 245, 249], fontStyle: 'bold' } },
    { content: computation.totalProgMingguIni > 0 ? formatNumberID(computation.totalProgMingguIni, 2) : '-', styles: { halign: 'right', fillColor: [253, 230, 138], fontStyle: 'bold' } },
    { content: formatNumberID(effectiveActualPct, 2), styles: { halign: 'right', fillColor: [241, 245, 249], fontStyle: 'bold' } },
    { content: '', styles: { fillColor: [241, 245, 249] } },
  ]);

  autoTable(doc, {
    startY: 37,
    margin: { left: 8, right: 8, bottom: 13 },
    head,
    body: bodyRows,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 6.5,
      cellPadding: 1.2,
      textColor: [15, 23, 42],
      lineColor: [30, 41, 59],
      lineWidth: 0.14,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [219, 234, 254],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 6.4,
      cellPadding: 1.2,
    },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 62 },
      2: { cellWidth: 16, halign: 'right' },
      3: { cellWidth: 12, halign: 'center' },
      4: { cellWidth: 26, halign: 'right' },
      5: { cellWidth: 14, halign: 'right' },
      6: { cellWidth: 15, halign: 'right' },
      7: { cellWidth: 16, halign: 'right' },
      8: { cellWidth: 15, halign: 'right' },
      9: { cellWidth: 15, halign: 'right' },
      10: { cellWidth: 14, halign: 'right' },
      11: { cellWidth: 14, halign: 'right' },
      12: { cellWidth: 14, halign: 'right' },
      13: { cellWidth: 'auto' },
    },
  });

  let y = getLastY(doc, 100) + 6;
  if (y + 42 > pageHeight - 12) {
    doc.addPage('a4', 'landscape');
    y = 14;
  }

  // Summary box
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text('Rencana Komulatif Progres s/d Minggu ini', 10, y);
  doc.text('=', 90, y);
  doc.text(`${formatNumberID(computation.plannedPct, 2)} %`, 114, y, { align: 'right' });

  y += 5;
  doc.text('Realisasi Komulatif Progres s/d Minggu ini', 10, y);
  doc.text('=', 90, y);
  doc.setFont('helvetica', 'bold');
  doc.text(`${formatNumberID(effectiveActualPct, 2)} %`, 114, y, { align: 'right' });

  y += 2;
  doc.setLineWidth(0.25);
  doc.line(10, y, 114, y);
  y += 4.5;
  doc.text('Deviasi ( Positif / Negatif )', 10, y);
  doc.text('=', 90, y);
  if (effectiveDeviationPct >= -0.05) {
    doc.setTextColor(4, 120, 87);
  } else {
    doc.setTextColor(185, 28, 28);
  }
  doc.text(
    `${effectiveDeviationPct > 0 ? '+' : ''}${formatNumberID(effectiveDeviationPct, 2)} %`,
    114,
    y,
    { align: 'right' },
  );

  // Signatures
  const sigY = y + 8;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Dibuat Oleh :', pageWidth * 0.25, sigY, { align: 'center' });
  doc.text('Disetujui Oleh :', pageWidth * 0.75, sigY, { align: 'center' });

  const dibuatName = meta.dibuatOleh || report.pelapor || '..............................';
  const disetujuiName = meta.disetujuiOleh || '..............................';
  doc.setFont('helvetica', 'bold');
  doc.text(dibuatName, pageWidth * 0.25, sigY + 18, { align: 'center' });
  doc.text(disetujuiName, pageWidth * 0.75, sigY + 18, { align: 'center' });

  // Append documentation photos if present
  if (report.dokumentasi && report.dokumentasi.length > 0) {
    await appendPhotosSection(
      doc,
      `Lampiran Dokumentasi Foto — Minggu ke-${report.mingguKe}`,
      `${project?.nama || 'CV Kurnia Agung Sentosa'} · ${periodeText} · ${report.dokumentasi.length} foto`,
      report.dokumentasi.map((photo) => ({
        photo,
        mingguKe: report.mingguKe,
        pelapor: report.pelapor,
      })),
      true,
    );
  }

  addPageNumbers(doc, `CV Kurnia Agung Sentosa — Laporan Kemajuan Minggu ke-${report.mingguKe}`);
  const fileName = `Opname-W${report.mingguKe}-${safeFileSlug(project?.kode || project?.nama || 'KAS')}.pdf`;
  doc.save(fileName);
  return fileName;
}

export async function downloadProgressDocsPdf({
  project,
  filterSummary,
  photos,
}: {
  project?: Project;
  filterSummary: string;
  photos: { photo: ProgressDocPhoto; report: ProgressReport }[];
}): Promise<string> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  await appendPhotosSection(
    doc,
    'Lampiran Dokumentasi Foto Kemajuan Pekerjaan',
    `${project?.nama || 'CV Kurnia Agung Sentosa'} · ${filterSummary} · ${photos.length} foto`,
    photos.map((entry) => ({
      photo: entry.photo,
      mingguKe: entry.report.mingguKe,
      pelapor: entry.report.pelapor,
    })),
    false,
  );
  addPageNumbers(doc, 'CV Kurnia Agung Sentosa — Lampiran Dokumentasi Foto Progress');
  const fileName = `Lampiran-Foto-Progress-${safeFileSlug(project?.kode || project?.nama || 'KAS')}.pdf`;
  doc.save(fileName);
  return fileName;
}

export async function downloadFormalProgressPdf({
  project,
  report,
  deltaActual,
  deviation,
  statusLabel,
}: {
  project?: Project;
  report: ProgressReport;
  deltaActual: number;
  deviation: number;
  statusLabel: string;
}): Promise<string> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(180, 83, 9);
  doc.text('CV KURNIA AGUNG SENTOSA', pageWidth / 2, 16, { align: 'center' });

  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(`LAPORAN PROGRES MINGGUAN — MINGGU KE-${report.mingguKe}`, pageWidth / 2, 23, {
    align: 'center',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `${project?.nama || 'CV Kurnia Agung Sentosa'}${project?.lokasi ? ` · ${project.lokasi}` : ''}`,
    pageWidth / 2,
    29,
    { align: 'center' },
  );

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.line(marginX, 32, pageWidth - marginX, 32);

  // Meta grid
  autoTable(doc, {
    startY: 36,
    margin: { left: marginX, right: marginX },
    theme: 'plain',
    styles: { fontSize: 9, cellPadding: 1.4, textColor: [15, 23, 42] },
    body: [
      ['Periode', `: ${report.periode || '-'}`, 'Pelapor', `: ${report.pelapor || '-'}`],
      ['Cuaca', `: ${report.cuaca || '-'}`, 'Status', `: ${statusLabel}`],
    ],
    columnStyles: {
      0: { cellWidth: 22, fontStyle: 'bold', textColor: [71, 85, 105] },
      1: { cellWidth: 70 },
      2: { cellWidth: 22, fontStyle: 'bold', textColor: [71, 85, 105] },
      3: { cellWidth: 'auto' },
    },
  });

  const kpiStartY = getLastY(doc, 48) + 4;
  const kpiW = (pageWidth - marginX * 2 - 8) / 3;
  const kpiItems = [
    { label: 'TARGET RENCANA', val: formatPercentID(report.plannedPct, 1), sub: `Kumulatif s/d M-${report.mingguKe}` },
    { label: 'REALISASI AKTUAL', val: formatPercentID(report.actualPct, 1), sub: `Kenaikan: ${deltaActual >= 0 ? '+' : ''}${formatPercentID(deltaActual, 1)}` },
    { label: 'DEVIASI', val: `${deviation > 0 ? '+' : ''}${formatPercentID(deviation, 1)}`, sub: statusLabel, isDev: true },
    { label: 'TENAGA KERJA', val: `${report.tenagaKerja}`, sub: 'Personel lapangan' },
    { label: 'CUACA LAPANGAN', val: report.cuaca || '-', sub: 'Kondisi mingguan' },
    { label: 'KODE PROYEK', val: project?.kode || '-', sub: 'Referensi kontrak' },
  ];

  kpiItems.forEach((item, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const x = marginX + col * (kpiW + 4);
    const y = kpiStartY + row * 22;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, y, kpiW, 18.5, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    doc.text(item.label, x + 3.5, y + 5);
    doc.setFontSize(12);
    if (item.isDev) {
      doc.setTextColor(deviation >= -0.05 ? 4 : 185, deviation >= -0.05 ? 120 : 28, deviation >= -0.05 ? 87 : 28);
    } else {
      doc.setTextColor(15, 23, 42);
    }
    doc.text(item.val, x + 3.5, y + 11.5, { maxWidth: kpiW - 7 });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(item.sub, x + 3.5, y + 15.8, { maxWidth: kpiW - 7 });
  });

  // Ringkasan pekerjaan
  const boxY = kpiStartY + 50;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('RINGKASAN PEKERJAAN MINGGUAN', marginX, boxY);
  doc.setDrawColor(203, 213, 225);
  doc.line(marginX, boxY + 2, pageWidth - marginX, boxY + 2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  const summaryLines = doc.splitTextToSize(report.ringkasan || '-', pageWidth - marginX * 2) as string[];
  doc.text(summaryLines, marginX, boxY + 8);

  const sigY = Math.min(248, boxY + 14 + summaryLines.length * 4.5 + 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  doc.text('Dibuat Oleh :', pageWidth * 0.28, sigY, { align: 'center' });
  doc.text('Disetujui Oleh :', pageWidth * 0.72, sigY, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(report.opnameMeta?.dibuatOleh || report.pelapor || '..............................', pageWidth * 0.28, sigY + 22, { align: 'center' });
  doc.text(report.opnameMeta?.disetujuiOleh || '..............................', pageWidth * 0.72, sigY + 22, { align: 'center' });

  if (report.dokumentasi && report.dokumentasi.length > 0) {
    await appendPhotosSection(
      doc,
      `Lampiran Dokumentasi Foto — Minggu ke-${report.mingguKe}`,
      `${project?.nama || 'CV Kurnia Agung Sentosa'} · ${report.periode || '-'} · ${report.dokumentasi.length} foto`,
      report.dokumentasi.map((photo) => ({
        photo,
        mingguKe: report.mingguKe,
        pelapor: report.pelapor,
      })),
      true,
    );
  }

  addPageNumbers(doc, `CV Kurnia Agung Sentosa — Laporan Progres Mingguan M-${report.mingguKe}`);
  const fileName = `Laporan-Mingguan-M${report.mingguKe}-${safeFileSlug(project?.kode || project?.nama || 'KAS')}.pdf`;
  doc.save(fileName);
  return fileName;
}
