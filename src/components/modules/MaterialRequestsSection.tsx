import { FormEvent, useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  CheckCircle2,
  PackagePlus,
  Pencil,
  Printer,
  ShoppingCart,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  MaterialItem,
  MaterialRequestItem,
  MaterialRequestPriority,
  MaterialRequestStatus,
  Project,
  WorkCategory,
} from '../../types';
import { formatNumberID, formatRupiah } from '../../utils/format';
import { escapeHtml } from '../../utils/print';
import { formatLongDateID, formatShortDateID, getTodayIsoWib } from '../../utils/workforce';
import { CategorySelect } from '../CategorySelect';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';

const SATUAN_PRESETS = [
  'zak', 'm³', 'm²', 'm', 'kg', 'ton', 'btg', 'lbr', 'bh', 'set', 'liter', 'dus', 'roll', 'unit', 'ls',
];

const STATUS_STYLE: Record<MaterialRequestStatus, string> = {
  Menunggu: 'text-amber-400',
  Disetujui: 'text-sky-400',
  'Diproses PO': 'text-indigo-300',
  Diterima: 'text-emerald-400',
  Ditolak: 'text-rose-400',
};

const PRIORITY_STYLE: Record<MaterialRequestPriority, string> = {
  Normal: 'text-slate-400',
  Mendesak: 'text-amber-400',
  Kritis: 'text-rose-400',
};

export function suggestRequestNumber(existing: MaterialRequestItem[]): string {
  const year = new Date().getFullYear();
  const nums = existing
    .map((r) => {
      const m = r.nomorRequest.match(/(\d+)$/);
      return m ? Number(m[1]) : 0;
    })
    .filter(Number.isFinite);
  const max = nums.length > 0 ? Math.max(...nums) : 0;
  return `MR/KAS/${year}/${String(max + 1).padStart(3, '0')}`;
}

export function buildMaterialRequestSlipHtml(
  req: MaterialRequestItem,
  project?: Project,
): string {
  const totalEstimasi = Math.round((req.jumlah || 0) * (req.estimasiHarga || 0));
  return `
    <div class="doc-header">
      <div class="doc-brand">CV Kurnia Agung Sentosa</div>
      <h1 class="doc-title">Bon Permintaan Material</h1>
      <p class="doc-subtitle">Nomor: <strong>${escapeHtml(req.nomorRequest)}</strong> &middot; Status: <strong>${escapeHtml(req.status)}</strong></p>
    </div>

    <div class="meta-grid">
      <div>
        <div class="meta-row"><span class="meta-label">Nama Proyek</span><span>:</span><span class="meta-val">${escapeHtml(project?.nama ?? '-')}</span></div>
        <div class="meta-row"><span class="meta-label">Lokasi Proyek</span><span>:</span><span class="meta-val">${escapeHtml(project?.lokasi ?? '-')}</span></div>
        <div class="meta-row"><span class="meta-label">Area Pekerjaan</span><span>:</span><span class="meta-val">${escapeHtml(req.areaPekerjaan || '-')}</span></div>
      </div>
      <div>
        <div class="meta-row"><span class="meta-label">Tanggal Request</span><span>:</span><span class="meta-val">${escapeHtml(formatLongDateID(req.tanggalRequest))}</span></div>
        <div class="meta-row"><span class="meta-label">Dibutuhkan Tgl</span><span>:</span><span class="meta-val">${escapeHtml(req.tanggalDibutuhkan ? formatLongDateID(req.tanggalDibutuhkan) : '-')}</span></div>
        <div class="meta-row"><span class="meta-label">Prioritas / Pemohon</span><span>:</span><span class="meta-val">${escapeHtml(req.prioritas)} &middot; ${escapeHtml(req.pemohon || '-')}</span></div>
      </div>
    </div>

    <table class="data-table rab-table" style="margin-top: 16px;">
      <thead>
        <tr>
          <th style="width: 34px;">No</th>
          <th style="width: 78px;">Kode</th>
          <th>Uraian Material</th>
          <th style="width: 90px;">Kategori</th>
          <th style="width: 78px;">Jumlah</th>
          <th style="width: 105px;">Est. Harga Sat.</th>
          <th style="width: 115px;">Est. Total</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td class="text-center">1</td>
          <td class="text-center mono">${escapeHtml(req.materialKode || '-')}</td>
          <td class="wrap-text"><strong>${escapeHtml(req.namaMaterial)}</strong></td>
          <td class="text-center">${escapeHtml(req.kategori)}</td>
          <td class="text-right mono">${escapeHtml(formatNumberID(req.jumlah, 2))} ${escapeHtml(req.satuan)}</td>
          <td class="text-right mono">${escapeHtml(formatRupiah(req.estimasiHarga))}</td>
          <td class="text-right mono"><strong>${escapeHtml(formatRupiah(totalEstimasi))}</strong></td>
        </tr>
        <tr class="total-row">
          <td colspan="6" class="text-right">TOTAL ESTIMASI BIAYA</td>
          <td class="text-right mono">${escapeHtml(formatRupiah(totalEstimasi))}</td>
        </tr>
      </tbody>
    </table>

    <div class="report-box">
      <div class="report-box-title">Catatan / Kebutuhan Lapangan</div>
      <p class="report-box-body">${escapeHtml(req.catatan || 'Tidak ada catatan tambahan.')}</p>
      ${req.nomorPo ? `<p class="report-box-body" style="margin-top:6px;"><strong>Referensi PO:</strong> ${escapeHtml(req.nomorPo)}</p>` : ''}
      ${req.alasanPenolakan ? `<p class="report-box-body" style="margin-top:6px;color:#B91C1C;"><strong>Alasan Penolakan:</strong> ${escapeHtml(req.alasanPenolakan)}</p>` : ''}
    </div>

    <div class="signatures" style="grid-template-columns: 1fr 1fr 1fr; gap: 24px; margin-top: 32px;">
      <div>
        <div class="sig-role">Diajukan Oleh,</div>
        <div class="sig-space"></div>
        <div class="sig-name">${escapeHtml(req.pemohon || 'Pemohon Lapangan')}</div>
        <div class="sig-role">Pemohon</div>
      </div>
      <div>
        <div class="sig-role">Diperiksa Oleh,</div>
        <div class="sig-space"></div>
        <div class="sig-name">Admin Logistik</div>
        <div class="sig-role">Bagian Gudang</div>
      </div>
      <div>
        <div class="sig-role">Disetujui Oleh,</div>
        <div class="sig-space"></div>
        <div class="sig-name">${escapeHtml(project?.manajer || 'Manajer Proyek')}</div>
        <div class="sig-role">Manajer Proyek</div>
      </div>
    </div>

    <div class="print-footer">
      <span>CV Kurnia Agung Sentosa — Sistem Manajemen Proyek</span>
      <span>Dicetak: ${escapeHtml(formatLongDateID(getTodayIsoWib()))}</span>
    </div>
  `;
}

export function buildMaterialRequestRecapHtml(
  requests: MaterialRequestItem[],
  project?: Project,
): string {
  const totalEst = requests
    .filter((r) => r.status !== 'Ditolak')
    .reduce((sum, r) => sum + (r.jumlah || 0) * (r.estimasiHarga || 0), 0);

  const rowsHtml =
    requests.length === 0
      ? `<tr><td colspan="10" class="text-center" style="padding:18px;">Belum ada data permintaan material.</td></tr>`
      : requests
          .map((r, idx) => {
            const est = Math.round((r.jumlah || 0) * (r.estimasiHarga || 0));
            const noteParts = [
              r.catatan?.trim() || '',
              r.alasanPenolakan?.trim() ? `Alasan ditolak: ${r.alasanPenolakan.trim()}` : '',
            ].filter(Boolean);
            const noteText = noteParts.length > 0 ? noteParts.join(' · ') : '-';
            return `<tr>
              <td class="text-center">${idx + 1}</td>
              <td class="mono">${escapeHtml(r.nomorRequest)}</td>
              <td class="text-center">${escapeHtml(formatShortDateID(r.tanggalRequest))}</td>
              <td><strong>${escapeHtml(r.namaMaterial)}</strong>${r.areaPekerjaan ? `<br/><span style="color:#475569;font-size:8px;">${escapeHtml(r.areaPekerjaan)}</span>` : ''}</td>
              <td class="text-center">${escapeHtml(r.kategori)}</td>
              <td class="text-right mono">${escapeHtml(formatNumberID(r.jumlah, 2))} ${escapeHtml(r.satuan)}</td>
              <td class="text-right mono">${escapeHtml(formatRupiah(est))}</td>
              <td>${escapeHtml(r.pemohon || '-')}</td>
              <td class="text-center"><strong>${escapeHtml(r.status)}</strong>${r.prioritas !== 'Normal' ? `<br/><span style="font-size:7.5px;">(${escapeHtml(r.prioritas)})</span>` : ''}</td>
              <td class="wrap-text">${escapeHtml(noteText)}</td>
            </tr>`;
          })
          .join('');

  return `
    <div class="doc-header">
      <div class="doc-brand">CV Kurnia Agung Sentosa</div>
      <h1 class="doc-title">Rekap Permintaan Material (Request)</h1>
      <p class="doc-subtitle">Proyek: ${escapeHtml(project?.nama ?? '-')} &middot; Tanggal Cetak: ${escapeHtml(formatLongDateID(getTodayIsoWib()))}</p>
    </div>

    <table class="data-table rab-table">
      <thead>
        <tr>
          <th style="width:24px;">No</th>
          <th style="width:98px;">No. Request</th>
          <th style="width:66px;">Tgl Req</th>
          <th>Material &amp; Area</th>
          <th style="width:74px;">Kategori</th>
          <th style="width:74px;">Jumlah</th>
          <th style="width:92px;">Est. Nilai</th>
          <th style="width:86px;">Pemohon</th>
          <th style="width:72px;">Status</th>
          <th style="width:130px;">Keterangan / Catatan</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        <tr class="total-row">
          <td colspan="6" class="text-right">TOTAL ESTIMASI (EXCL. DITOLAK)</td>
          <td class="text-right mono">${escapeHtml(formatRupiah(totalEst))}</td>
          <td colspan="3"></td>
        </tr>
      </tbody>
    </table>

    <div class="signatures" style="margin-top: 28px;">
      <div>
        <div class="sig-role">Disusun Oleh,</div>
        <div class="sig-space"></div>
        <div class="sig-name">Logistik / Admin Gudang</div>
      </div>
      <div>
        <div class="sig-role">Disetujui Oleh,</div>
        <div class="sig-space"></div>
        <div class="sig-name">${escapeHtml(project?.manajer || 'Manajer Proyek')}</div>
      </div>
    </div>
  `;
}

export function downloadMaterialRequestSlipPdf(
  req: MaterialRequestItem,
  project?: Project,
): string {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const totalEstimasi = Math.round((req.jumlah || 0) * (req.estimasiHarga || 0));

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(180, 83, 9);
  doc.text('CV KURNIA AGUNG SENTOSA', 14, 15);

  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text('BON PERMINTAAN MATERIAL', 105, 22, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`No. Request: ${req.nomorRequest}  |  Status: ${req.status}`, 105, 27, { align: 'center' });

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.line(14, 31, 196, 31);

  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  const leftMeta = [
    ['Nama Proyek', project?.nama ?? '-'],
    ['Lokasi Proyek', project?.lokasi ?? '-'],
    ['Area Pekerjaan', req.areaPekerjaan || '-'],
  ];
  const rightMeta = [
    ['Tanggal Request', formatLongDateID(req.tanggalRequest)],
    ['Dibutuhkan Tgl', req.tanggalDibutuhkan ? formatLongDateID(req.tanggalDibutuhkan) : '-'],
    ['Prioritas / Pemohon', `${req.prioritas} · ${req.pemohon || '-'}`],
  ];
  leftMeta.forEach(([k, v], i) => {
    const y = 38 + i * 5.5;
    doc.setFont('helvetica', 'bold');
    doc.text(`${k}:`, 14, y);
    doc.setFont('helvetica', 'normal');
    doc.text(String(v).slice(0, 42), 44, y);
  });
  rightMeta.forEach(([k, v], i) => {
    const y = 38 + i * 5.5;
    doc.setFont('helvetica', 'bold');
    doc.text(`${k}:`, 112, y);
    doc.setFont('helvetica', 'normal');
    doc.text(String(v).slice(0, 42), 146, y);
  });

  autoTable(doc, {
    startY: 58,
    head: [['No', 'Kode', 'Uraian Material', 'Kategori', 'Jumlah', 'Est. Harga Sat.', 'Est. Total']],
    body: [
      [
        '1',
        req.materialKode || '-',
        req.namaMaterial,
        req.kategori,
        `${formatNumberID(req.jumlah, 2)} ${req.satuan}`,
        formatRupiah(req.estimasiHarga),
        formatRupiah(totalEstimasi),
      ],
      [
        { content: 'TOTAL ESTIMASI BIAYA', colSpan: 6, styles: { halign: 'right', fontStyle: 'bold', fillColor: [241, 245, 249] } },
        { content: formatRupiah(totalEstimasi), styles: { halign: 'right', fontStyle: 'bold', fillColor: [241, 245, 249] } },
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [219, 234, 254], textColor: [15, 23, 42], fontSize: 8.5, halign: 'center' },
    styles: { fontSize: 8.5, textColor: [15, 23, 42], cellPadding: 2.5 },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      1: { halign: 'center', cellWidth: 20 },
      3: { halign: 'center', cellWidth: 24 },
      4: { halign: 'right', cellWidth: 24 },
      5: { halign: 'right', cellWidth: 28 },
      6: { halign: 'right', cellWidth: 30 },
    },
  });

  const afterTableY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 95;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Catatan / Alasan Kebutuhan:', 14, afterTableY + 10);
  doc.setFont('helvetica', 'normal');
  const noteLines = doc.splitTextToSize(req.catatan || 'Tidak ada catatan tambahan.', 182);
  doc.text(noteLines, 14, afterTableY + 15);

  const sigY = afterTableY + 25 + noteLines.length * 4.5;
  doc.setFontSize(9);
  doc.text('Diajukan Oleh,', 38, sigY, { align: 'center' });
  doc.text('Diperiksa Oleh,', 105, sigY, { align: 'center' });
  doc.text('Disetujui Oleh,', 172, sigY, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.text(req.pemohon || 'Pemohon', 38, sigY + 18, { align: 'center' });
  doc.text('Admin Logistik', 105, sigY + 18, { align: 'center' });
  doc.text(project?.manajer || 'Manajer Proyek', 172, sigY + 18, { align: 'center' });

  const fileName = `${req.nomorRequest.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;
  doc.save(fileName);
  return fileName;
}

export function downloadMaterialRequestRecapPdf(
  requests: MaterialRequestItem[],
  project?: Project,
): string {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const totalEst = requests
    .filter((r) => r.status !== 'Ditolak')
    .reduce((sum, r) => sum + (r.jumlah || 0) * (r.estimasiHarga || 0), 0);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(180, 83, 9);
  doc.text('CV KURNIA AGUNG SENTOSA', 14, 14);
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('REKAP PERMINTAAN MATERIAL (REQUEST)', 148.5, 20, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Proyek: ${project?.nama ?? '-'}  |  Dicetak: ${formatLongDateID(getTodayIsoWib())}`, 148.5, 25, { align: 'center' });

  autoTable(doc, {
    startY: 30,
    head: [['No', 'No. Request', 'Tgl Req', 'Material', 'Area', 'Kategori', 'Jumlah', 'Est. Nilai', 'Pemohon', 'Status', 'Keterangan / Catatan']],
    body: [
      ...requests.map((r, i) => {
        const noteParts = [
          r.catatan?.trim() || '',
          r.alasanPenolakan?.trim() ? `Alasan ditolak: ${r.alasanPenolakan.trim()}` : '',
        ].filter(Boolean);
        return [
          String(i + 1),
          r.nomorRequest,
          formatShortDateID(r.tanggalRequest),
          r.namaMaterial,
          r.areaPekerjaan || '-',
          r.kategori,
          `${formatNumberID(r.jumlah, 2)} ${r.satuan}`,
          formatRupiah(Math.round((r.jumlah || 0) * (r.estimasiHarga || 0))),
          r.pemohon || '-',
          r.prioritas !== 'Normal' ? `${r.status}\n(${r.prioritas})` : r.status,
          noteParts.length > 0 ? noteParts.join(' · ') : '-',
        ];
      }),
      [
        { content: 'TOTAL ESTIMASI (EXCL. DITOLAK)', colSpan: 7, styles: { halign: 'right', fontStyle: 'bold', fillColor: [241, 245, 249] } },
        { content: formatRupiah(totalEst), styles: { halign: 'right', fontStyle: 'bold', fillColor: [241, 245, 249] } },
        { content: '', colSpan: 3, styles: { fillColor: [241, 245, 249] } },
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [219, 234, 254], textColor: [15, 23, 42], fontSize: 7.5, halign: 'center' },
    styles: { fontSize: 7.5, textColor: [15, 23, 42], cellPadding: 2 },
    columnStyles: {
      0: { halign: 'center', cellWidth: 8 },
      2: { halign: 'center', cellWidth: 18 },
      5: { halign: 'center', cellWidth: 20 },
      6: { halign: 'right', cellWidth: 21 },
      7: { halign: 'right', cellWidth: 24 },
      9: { halign: 'center', cellWidth: 20 },
      10: { cellWidth: 42 },
    },
  });

  const fileName = `Request-Material-${(project?.kode || 'Proyek').replace(/\s+/g, '-')}-${getTodayIsoWib()}.pdf`;
  doc.save(fileName);
  return fileName;
}

interface MaterialRequestsTableProps {
  requests: MaterialRequestItem[];
  readOnly?: boolean;
  canCreatePo?: boolean;
  onApprove: (req: MaterialRequestItem) => void;
  onReject: (req: MaterialRequestItem) => void;
  onCreatePo: (req: MaterialRequestItem) => void;
  onReceiveToStock: (req: MaterialRequestItem) => void;
  onPrintSlip: (req: MaterialRequestItem) => void;
  onEdit: (req: MaterialRequestItem) => void;
  onDelete: (req: MaterialRequestItem) => void;
}

export function MaterialRequestsTable({
  requests,
  readOnly = false,
  canCreatePo = false,
  onApprove,
  onReject,
  onCreatePo,
  onReceiveToStock,
  onPrintSlip,
  onEdit,
  onDelete,
}: MaterialRequestsTableProps) {
  const [rejectTarget, setRejectTarget] = useState<MaterialRequestItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<MaterialRequestItem | null>(null);

  const handleConfirmReject = (e: FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    onReject({
      ...rejectTarget,
      status: 'Ditolak',
      alasanPenolakan: rejectReason.trim() || 'Ditolak oleh penanggung jawab.',
    });
    setRejectTarget(null);
    setRejectReason('');
  };

  return (
    <>
      <div className="kas-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto max-h-[580px]">
          <table className="w-full text-left border-collapse min-w-[1020px] text-[12.5px]">
            <thead className="sticky top-0 bg-[#081424] z-10">
              <tr className="border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                <th className="py-3 px-4 w-36">No. Request</th>
                <th className="py-3 px-4">Material &amp; Area Pekerjaan</th>
                <th className="py-3 px-3 text-right w-32">Jumlah</th>
                <th className="py-3 px-3 text-right w-36">Est. Nilai</th>
                <th className="py-3 px-3 w-36">Pemohon &amp; Prioritas</th>
                <th className="py-3 px-3 w-36">Status</th>
                <th className="py-3 px-4 text-right w-56">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152842]">
              {requests.map((r) => {
                const estTotal = Math.round((r.jumlah || 0) * (r.estimasiHarga || 0));
                return (
                  <tr key={r.id} className="hover:bg-[#102038] transition-colors">
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="font-mono text-amber-400 text-xs">{r.nomorRequest}</div>
                      <div className="text-[10.5px] text-slate-400 mt-0.5">
                        Req: {formatShortDateID(r.tanggalRequest)}
                      </div>
                      {r.tanggalDibutuhkan && (
                        <div className="text-[10.5px] text-slate-500">
                          Butuh: {formatShortDateID(r.tanggalDibutuhkan)}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-white">
                        {r.namaMaterial}{' '}
                        {r.materialKode && (
                          <span className="font-mono text-[11px] text-slate-400">({r.materialKode})</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {r.kategori}
                        {r.areaPekerjaan ? ` · ${r.areaPekerjaan}` : ''}
                      </div>
                      {r.catatan && (
                        <div className="text-[10.5px] text-slate-500 mt-0.5 line-clamp-1" title={r.catatan}>
                          {r.catatan}
                        </div>
                      )}
                      {r.alasanPenolakan && r.status === 'Ditolak' && (
                        <div className="text-[10.5px] text-rose-300 mt-0.5">
                          Alasan: {r.alasanPenolakan}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-white whitespace-nowrap">
                      {formatNumberID(r.jumlah, 2)}{' '}
                      <span className="font-normal text-slate-400">{r.satuan}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="font-mono tabular-nums text-slate-200">{formatRupiah(estTotal)}</div>
                      <div className="text-[10.5px] text-slate-500 tabular-nums">
                        @{formatRupiah(r.estimasiHarga)}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="text-slate-200 text-xs truncate max-w-[140px]" title={r.pemohon}>
                        {r.pemohon || '-'}
                      </div>
                      <div className={`text-[11px] font-semibold mt-0.5 ${PRIORITY_STYLE[r.prioritas]}`}>
                        {r.prioritas}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className={`text-xs font-semibold ${STATUS_STYLE[r.status]}`}>{r.status}</div>
                      {r.nomorPo && (
                        <div className="text-[10.5px] font-mono text-indigo-300/90 mt-0.5">
                          {r.nomorPo}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {!readOnly && r.status === 'Menunggu' && (
                          <>
                            <button
                              type="button"
                              onClick={() => onApprove(r)}
                              className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                              title="Setujui permintaan"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Setujui
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectTarget(r);
                                setRejectReason('');
                              }}
                              className="h-7 w-7 rounded-md border border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 flex items-center justify-center cursor-pointer"
                              title="Tolak permintaan"
                              aria-label={`Tolak ${r.nomorRequest}`}
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {!readOnly && canCreatePo && (r.status === 'Menunggu' || r.status === 'Disetujui') && (
                          <button
                            type="button"
                            onClick={() => onCreatePo(r)}
                            className="h-7 w-7 rounded-md border border-sky-500/40 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20 flex items-center justify-center cursor-pointer"
                            title="Buat Draft PO di Procurement"
                            aria-label={`Buat PO ${r.nomorRequest}`}
                          >
                            <ShoppingCart className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {!readOnly && (r.status === 'Disetujui' || r.status === 'Diproses PO') && (
                          <button
                            type="button"
                            onClick={() => onReceiveToStock(r)}
                            className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-amber-500/40 bg-amber-500/10 text-[11px] font-medium text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                            title="Terima barang & tambahkan ke stok gudang"
                          >
                            <PackagePlus className="w-3 h-3" /> Terima
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onPrintSlip(r)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-amber-300 hover:bg-[#162C4A] cursor-pointer"
                          title="Cetak Bon Permintaan Material"
                          aria-label={`Cetak ${r.nomorRequest}`}
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        {!readOnly && r.status !== 'Diterima' && (
                          <button
                            type="button"
                            onClick={() => onEdit(r)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer"
                            title="Edit request"
                            aria-label={`Edit ${r.nomorRequest}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(r)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                            title="Hapus request"
                            aria-label={`Hapus ${r.nomorRequest}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {requests.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400 text-xs">
                    Belum ada permintaan material. Klik tombol &ldquo;Request Material&rdquo; untuk mengajukan kebutuhan lapangan.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Reject Reason Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Tolak Permintaan Material"
        subtitle={rejectTarget ? `${rejectTarget.nomorRequest} · ${rejectTarget.namaMaterial}` : undefined}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleConfirmReject} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">
              Alasan Penolakan
            </label>
            <textarea
              rows={3}
              required
              placeholder="Contoh: Stok cadangan masih mencukupi di gudang utama..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-rose-400"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#1B2F4A]">
            <button
              type="button"
              onClick={() => setRejectTarget(null)}
              className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-[#13253E] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-rose-500 hover:bg-rose-600 text-xs font-semibold text-white cursor-pointer"
            >
              Konfirmasi Tolak
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget ? `${deleteTarget.nomorRequest} (${deleteTarget.namaMaterial})` : ''}
        description="Permintaan material ini akan dihapus dari daftar request proyek."
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) onDelete(deleteTarget);
          setDeleteTarget(null);
        }}
      />
    </>
  );
}

interface MaterialRequestFormModalProps {
  open: boolean;
  onClose: () => void;
  editing: MaterialRequestItem | null;
  presetMaterial: MaterialItem | null;
  materials: MaterialItem[];
  existingRequests: MaterialRequestItem[];
  categories: WorkCategory[];
  onAddCategory: (name: string) => WorkCategory | null;
  defaultRequester?: string;
  onSave: (payload: Omit<MaterialRequestItem, 'id' | 'createdAt'>, editingId?: string) => void;
}

export function MaterialRequestFormModal({
  open,
  onClose,
  editing,
  presetMaterial,
  materials,
  existingRequests,
  categories,
  onAddCategory,
  defaultRequester = '',
  onSave,
}: MaterialRequestFormModalProps) {
  const todayIso = useMemo(() => getTodayIsoWib(), []);
  const [sourceMode, setSourceMode] = useState<'inventory' | 'manual'>('inventory');
  const [nomorRequest, setNomorRequest] = useState('');
  const [materialId, setMaterialId] = useState('');
  const [materialKode, setMaterialKode] = useState('');
  const [namaMaterial, setNamaMaterial] = useState('');
  const [kategori, setKategori] = useState<WorkCategory>(categories[0] ?? 'Struktur');
  const [satuan, setSatuan] = useState('zak');
  const [jumlah, setJumlah] = useState('10');
  const [estimasiHarga, setEstimasiHarga] = useState('');
  const [tanggalRequest, setTanggalRequest] = useState(todayIso);
  const [tanggalDibutuhkan, setTanggalDibutuhkan] = useState(todayIso);
  const [prioritas, setPrioritas] = useState<MaterialRequestPriority>('Normal');
  const [pemohon, setPemohon] = useState(defaultRequester);
  const [areaPekerjaan, setAreaPekerjaan] = useState('');
  const [catatan, setCatatan] = useState('');

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setSourceMode(editing.materialId ? 'inventory' : 'manual');
      setNomorRequest(editing.nomorRequest);
      setMaterialId(editing.materialId ?? '');
      setMaterialKode(editing.materialKode ?? '');
      setNamaMaterial(editing.namaMaterial);
      setKategori(editing.kategori);
      setSatuan(editing.satuan);
      setJumlah(String(editing.jumlah));
      setEstimasiHarga(String(editing.estimasiHarga));
      setTanggalRequest(editing.tanggalRequest || todayIso);
      setTanggalDibutuhkan(editing.tanggalDibutuhkan || todayIso);
      setPrioritas(editing.prioritas);
      setPemohon(editing.pemohon);
      setAreaPekerjaan(editing.areaPekerjaan);
      setCatatan(editing.catatan);
      return;
    }

    setNomorRequest(suggestRequestNumber(existingRequests));
    setTanggalRequest(todayIso);
    setTanggalDibutuhkan(todayIso);
    setPemohon(defaultRequester);
    setAreaPekerjaan('');
    setCatatan('');

    if (presetMaterial) {
      const needQty =
        presetMaterial.stok <= presetMaterial.minStok
          ? Math.max(presetMaterial.minStok * 2 - presetMaterial.stok, presetMaterial.minStok, 10)
          : 10;
      setSourceMode('inventory');
      setMaterialId(presetMaterial.id);
      setMaterialKode(presetMaterial.kode);
      setNamaMaterial(presetMaterial.nama);
      setKategori(presetMaterial.kategori);
      setSatuan(presetMaterial.satuan);
      setJumlah(String(needQty));
      setEstimasiHarga(String(presetMaterial.hargaSatuan));
      setPrioritas(presetMaterial.stok <= 0 ? 'Kritis' : presetMaterial.stok <= presetMaterial.minStok ? 'Mendesak' : 'Normal');
    } else if (materials.length > 0) {
      const first = materials[0];
      setSourceMode('inventory');
      setMaterialId(first.id);
      setMaterialKode(first.kode);
      setNamaMaterial(first.nama);
      setKategori(first.kategori);
      setSatuan(first.satuan);
      setJumlah('10');
      setEstimasiHarga(String(first.hargaSatuan));
      setPrioritas('Normal');
    } else {
      setSourceMode('manual');
      setMaterialId('');
      setMaterialKode('');
      setNamaMaterial('');
      setKategori(categories[0] ?? 'Struktur');
      setSatuan('zak');
      setJumlah('10');
      setEstimasiHarga('');
      setPrioritas('Normal');
    }
  }, [open, editing, presetMaterial, materials, existingRequests, categories, defaultRequester, todayIso]);

  const linkedMaterial = useMemo(
    () => (sourceMode === 'inventory' ? materials.find((m) => m.id === materialId) ?? null : null),
    [sourceMode, materials, materialId],
  );

  const handleSelectInventory = (id: string) => {
    setMaterialId(id);
    const found = materials.find((m) => m.id === id);
    if (found) {
      setMaterialKode(found.kode);
      setNamaMaterial(found.nama);
      setKategori(found.kategori);
      setSatuan(found.satuan);
      setEstimasiHarga(String(found.hargaSatuan));
    }
  };

  const qtyVal = Math.max(0, Number(jumlah.replace(',', '.')) || 0);
  const priceVal = Number(estimasiHarga.replace(/[^\d]/g, '')) || 0;
  const estTotal = Math.round(qtyVal * priceVal);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!namaMaterial.trim() || qtyVal <= 0) return;

    onSave(
      {
        nomorRequest: nomorRequest.trim() || suggestRequestNumber(existingRequests),
        tanggalRequest: tanggalRequest || todayIso,
        tanggalDibutuhkan: tanggalDibutuhkan || tanggalRequest || todayIso,
        materialId: sourceMode === 'inventory' && materialId ? materialId : null,
        materialKode: sourceMode === 'inventory' ? materialKode : materialKode.trim(),
        namaMaterial: namaMaterial.trim(),
        kategori,
        satuan: satuan.trim() || 'unit',
        jumlah: qtyVal,
        estimasiHarga: priceVal,
        prioritas,
        pemohon: pemohon.trim() || defaultRequester || 'Tim Lapangan',
        areaPekerjaan: areaPekerjaan.trim(),
        catatan: catatan.trim(),
        status: editing?.status ?? 'Menunggu',
        nomorPo: editing?.nomorPo,
        alasanPenolakan: editing?.alasanPenolakan,
      },
      editing?.id,
    );
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit Permintaan Material' : 'Buat Request Material Baru'}
      subtitle="Ajukan kebutuhan material lapangan untuk persetujuan, pembuatan PO, dan penerimaan stok gudang."
      maxWidth="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 p-1 rounded-lg bg-[#081322] border border-[#1E3552]">
          <button
            type="button"
            disabled={materials.length === 0}
            onClick={() => {
              setSourceMode('inventory');
              if (!materialId && materials[0]) handleSelectInventory(materials[0].id);
            }}
            className={`py-1.5 rounded-md text-xs cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              sourceMode === 'inventory'
                ? 'bg-[#E8831A] text-[#110C04] font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Pilih dari Inventaris
          </button>
          <button
            type="button"
            onClick={() => {
              setSourceMode('manual');
              setMaterialId('');
              setMaterialKode('');
            }}
            className={`py-1.5 rounded-md text-xs cursor-pointer transition-colors ${
              sourceMode === 'manual'
                ? 'bg-[#E8831A] text-[#110C04] font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Material Baru / Manual
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">No. Request</label>
            <input
              type="text"
              value={nomorRequest}
              onChange={(e) => setNomorRequest(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono text-amber-300 focus:outline-none focus:border-[#E8831A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Prioritas</label>
            <select
              value={prioritas}
              onChange={(e) => setPrioritas(e.target.value as MaterialRequestPriority)}
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
            >
              <option value="Normal" className="bg-[#081526]">Normal</option>
              <option value="Mendesak" className="bg-[#081526]">Mendesak</option>
              <option value="Kritis" className="bg-[#081526]">Kritis (Stok Habis / Stop Kerja)</option>
            </select>
          </div>
        </div>

        {sourceMode === 'inventory' ? (
          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Material dari Gudang</label>
            <select
              value={materialId}
              onChange={(e) => handleSelectInventory(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
            >
              {materials.map((m) => (
                <option key={m.id} value={m.id} className="bg-[#081526]">
                  {m.kode} — {m.nama} (Stok: {formatNumberID(m.stok, 0)} {m.satuan})
                </option>
              ))}
            </select>
            {linkedMaterial && (
              <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                Stok saat ini:{' '}
                <span className={linkedMaterial.stok <= linkedMaterial.minStok ? 'text-amber-400 font-semibold' : 'text-emerald-400 font-semibold'}>
                  {formatNumberID(linkedMaterial.stok, 0)} {linkedMaterial.satuan}
                </span>{' '}
                · Min. stok: {formatNumberID(linkedMaterial.minStok, 0)} {linkedMaterial.satuan} · Lokasi: {linkedMaterial.lokasiSimpan}
              </p>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Nama Material</label>
              <input
                required
                type="text"
                placeholder="Contoh: Besi Beton Ulir D16"
                value={namaMaterial}
                onChange={(e) => setNamaMaterial(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Kode (Opsional)</label>
              <input
                type="text"
                placeholder="M-XX"
                value={materialKode}
                onChange={(e) => setMaterialKode(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono text-amber-300 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <CategorySelect
              label="Kategori Pekerjaan"
              value={kategori}
              categories={categories}
              onChange={(val) => setKategori(val)}
              onAddCategory={onAddCategory}
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Jumlah Diminta</label>
              <input
                required
                type="number"
                min={0.01}
                step="any"
                value={jumlah}
                onChange={(e) => setJumlah(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono tabular-nums text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Satuan</label>
              <input
                required
                type="text"
                list="kas-mr-satuan"
                value={satuan}
                onChange={(e) => setSatuan(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              />
              <datalist id="kas-mr-satuan">
                {SATUAN_PRESETS.map((s) => <option key={s} value={s} />)}
              </datalist>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Est. Harga Satuan (Rp)</label>
            <input
              type="text"
              inputMode="numeric"
              value={estimasiHarga}
              onChange={(e) => setEstimasiHarga(e.target.value.replace(/[^\d]/g, ''))}
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono tabular-nums text-white focus:outline-none focus:border-[#E8831A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Tgl Request</label>
            <input
              type="date"
              required
              value={tanggalRequest}
              onChange={(e) => setTanggalRequest(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white focus:outline-none focus:border-[#E8831A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Dibutuhkan Tgl</label>
            <input
              type="date"
              required
              value={tanggalDibutuhkan}
              onChange={(e) => setTanggalDibutuhkan(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white focus:outline-none focus:border-[#E8831A]"
            />
          </div>
        </div>

        <div className="rounded-lg bg-[#081322] border border-[#1B2F4A] px-3.5 py-2.5 flex items-center justify-between text-xs">
          <span className="text-slate-400">Estimasi Total Nilai Request</span>
          <span className="font-mono font-bold text-amber-400 tabular-nums">{formatRupiah(estTotal)}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Pemohon</label>
            <input
              type="text"
              placeholder="Nama pengaju / mandor..."
              value={pemohon}
              onChange={(e) => setPemohon(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Area / Lokasi Pekerjaan</label>
            <input
              type="text"
              placeholder="Contoh: Cor Kolom Lt. 2 / Dinding Luar"
              value={areaPekerjaan}
              onChange={(e) => setAreaPekerjaan(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-200 mb-1.5">Catatan / Alasan Kebutuhan</label>
          <textarea
            rows={2}
            placeholder="Spesifikasi tambahan, merek yang diminta, atau urgensi pekerjaan..."
            value={catatan}
            onChange={(e) => setCatatan(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-[#1B2F4A]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-[#13253E] cursor-pointer"
          >
            Batal
          </button>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer"
          >
            {editing ? 'Simpan Perubahan' : 'Ajukan Request'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
