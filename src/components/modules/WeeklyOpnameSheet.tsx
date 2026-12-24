import { KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Check,
  Copy,
  FileSpreadsheet,
  Filter,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import {
  ProgressOpnameMeta,
  ProgressReport,
  Project,
  RabItem,
} from '../../types';
import { formatNumberID, formatPercentID } from '../../utils/format';
import {
  addDaysIso,
  calcDurationDays,
  computeWeekOpname,
  exportOpnameWorkbookXlsx,
  formatLongDateID,
  formatWeekPeriod,
  parseLocalizedDecimal,
} from '../../utils/opnameExcel';
import { downloadOpnamePdf, downloadRabPdf } from '../../utils/opnamePdf';
import { escapeHtml } from '../../utils/print';
import { ConfirmDialog } from '../ConfirmDialog';
import { PrintPreviewModal, PrintPreviewPayload } from '../PrintPreviewModal';

interface WeeklyOpnameSheetProps {
  rabItems: RabItem[];
  reports: ProgressReport[];
  project?: Project;
  defaultReporter?: string;
  onAddReport: (report: ProgressReport) => void;
  onUpdateReport: (id: string, patch: Partial<ProgressReport>) => void;
  onDeleteReport: (id: string) => void;
  onNavigateRab?: () => void;
  onOpenDocs?: (weekId: string) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

type BottomTab = 'RAB' | string; // report.id or 'RAB'

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function WeeklyOpnameSheet({
  rabItems,
  reports,
  project,
  defaultReporter = '',
  onAddReport,
  onUpdateReport,
  onDeleteReport,
  onNavigateRab,
  onOpenDocs,
  onNotify,
}: WeeklyOpnameSheetProps) {
  const reportsAsc = useMemo(
    () => [...reports].sort((a, b) => a.mingguKe - b.mingguKe),
    [reports],
  );

  const [activeTab, setActiveTab] = useState<BottomTab>(() =>
    reportsAsc.length > 0 ? reportsAsc[reportsAsc.length - 1].id : 'RAB',
  );
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [onlyRemaining, setOnlyRemaining] = useState(false);
  const [editingHeader, setEditingHeader] = useState(false);
  const [copied, setCopied] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ProgressReport | null>(null);
  const [printPreview, setPrintPreview] = useState<PrintPreviewPayload | null>(null);

  // Active cell buffer so typing Indonesian decimals like "12,5" never fights React state
  const [editingCellId, setEditingCellId] = useState<string | null>(null);
  const [editingCellValue, setEditingCellValue] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteValue, setEditingNoteValue] = useState('');
  const volumeInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Keep activeTab valid when reports change (e.g. after adding/deleting a week)
  useEffect(() => {
    if (activeTab === 'RAB') return;
    const exists = reportsAsc.some((r) => r.id === activeTab);
    if (!exists) {
      setActiveTab(reportsAsc.length > 0 ? reportsAsc[reportsAsc.length - 1].id : 'RAB');
    }
  }, [reportsAsc, activeTab]);

  const activeReport = useMemo(
    () => (activeTab === 'RAB' ? null : reportsAsc.find((r) => r.id === activeTab) ?? null),
    [reportsAsc, activeTab],
  );

  const computation = useMemo(
    () => computeWeekOpname(rabItems, reportsAsc, activeReport),
    [rabItems, reportsAsc, activeReport],
  );

  // Precompute tab color statuses for every W1..Wn sheet tab (green = ahead/on track, red = behind)
  const weekTabStats = useMemo(() => {
    return reportsAsc.map((rep) => {
      const comp = computeWeekOpname(rabItems, reportsAsc, rep);
      const actual = comp.hasAnyOpnameEntries ? comp.totalProgSdIni : rep.actualPct;
      const dev = actual - comp.plannedPct;
      return {
        rep,
        actual,
        planned: comp.plannedPct,
        dev,
        isBehind: dev < -0.05,
      };
    });
  }, [rabItems, reportsAsc]);

  const categoriesList = useMemo(
    () => computation.groups.map((g) => g.kategori),
    [computation.groups],
  );

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return computation.groups
      .filter((g) => categoryFilter === 'ALL' || g.kategori === categoryFilter)
      .map((g) => ({
        ...g,
        rows: g.rows.filter((row) => {
          if (onlyRemaining && row.tahapPct >= 99.99) return false;
          if (!q) return true;
          return (
            row.item.uraian.toLowerCase().includes(q) ||
            row.item.kode.toLowerCase().includes(q) ||
            row.keterangan.toLowerCase().includes(q)
          );
        }),
      }))
      .filter((g) => g.rows.length > 0);
  }, [computation.groups, categoryFilter, onlyRemaining, search]);

  const flatRowIds = useMemo(
    () => filteredGroups.flatMap((g) => g.rows.map((r) => r.item.id)),
    [filteredGroups],
  );

  const effectiveMeta: ProgressOpnameMeta = useMemo(
    () => activeReport?.opnameMeta ?? {},
    [activeReport],
  );

  const displayDuration = useMemo(() => {
    if (effectiveMeta.durasiHari && effectiveMeta.durasiHari > 0) return effectiveMeta.durasiHari;
    return calcDurationDays(project?.startDate, project?.endDate);
  }, [effectiveMeta.durasiHari, project?.startDate, project?.endDate]);

  const effectiveActualPct = activeReport
    ? computation.hasAnyOpnameEntries
      ? computation.totalProgSdIni
      : activeReport.actualPct
    : 0;
  const effectiveDeviationPct = activeReport ? effectiveActualPct - computation.plannedPct : 0;

  const handleAddNextWeek = () => {
    const prev = reportsAsc[reportsAsc.length - 1];
    const nextWeekNum = prev ? prev.mingguKe + 1 : 1;
    const prevEnd = prev?.opnameMeta?.tanggalSelesai;
    const startIso = prevEnd
      ? addDaysIso(prevEnd, 1)
      : project?.startDate && /^\d{4}-\d{2}-\d{2}$/.test(project.startDate)
        ? project.startDate
        : todayIso();
    const endIso = addDaysIso(startIso, 6);
    const totalDays = calcDurationDays(project?.startDate, project?.endDate);
    const suggestedPlanned =
      totalDays > 0
        ? Math.min(100, Math.round(((nextWeekNum * 7) / totalDays) * 1000) / 10)
        : prev
          ? Math.min(100, Math.round((prev.plannedPct + 10) * 10) / 10)
          : 10;
    const carriedActual = prev
      ? Math.round(
          (weekTabStats[weekTabStats.length - 1]?.actual ?? prev.actualPct) * 100,
        ) / 100
      : 0;

    const newId = `PRG-${Date.now()}`;
    const newReport: ProgressReport = {
      id: newId,
      mingguKe: nextWeekNum,
      periode: formatWeekPeriod(startIso, endIso),
      plannedPct: suggestedPlanned,
      actualPct: carriedActual,
      cuaca: 'Cerah',
      tenagaKerja: prev?.tenagaKerja ?? 0,
      ringkasan: `Laporan kemajuan pekerjaan Minggu ke-${nextWeekNum}.`,
      pelapor: defaultReporter || prev?.pelapor || '-',
      opnameItems: {},
      opnameMeta: {
        tanggalMulai: startIso,
        tanggalSelesai: endIso,
        durasiHari: prev?.opnameMeta?.durasiHari || (totalDays > 0 ? totalDays : undefined),
        noOk: prev?.opnameMeta?.noOk || project?.kode || '',
        tanggalOk: prev?.opnameMeta?.tanggalOk || project?.startDate || '',
        dibuatOleh: prev?.opnameMeta?.dibuatOleh || defaultReporter || '',
        disetujuiOleh: prev?.opnameMeta?.disetujuiOleh || '',
      },
    };

    onAddReport(newReport);
    setActiveTab(newId);
    onNotify(`Lembar Minggu ke-${nextWeekNum} (W${nextWeekNum}) dibuat.`);
  };

  const commitItemVolume = (itemId: string, newVolumeRaw: string | number) => {
    if (!activeReport) return;
    const vol =
      typeof newVolumeRaw === 'number'
        ? Math.max(0, newVolumeRaw)
        : parseLocalizedDecimal(newVolumeRaw);

    const prevItems = activeReport.opnameItems ?? {};
    const prevEntry = prevItems[itemId];
    const nextItems: NonNullable<ProgressReport['opnameItems']> = { ...prevItems };

    if (vol <= 0 && (!prevEntry?.keterangan || !prevEntry.keterangan.trim())) {
      delete nextItems[itemId];
    } else {
      nextItems[itemId] = {
        volMingguIni: Math.round(vol * 1000) / 1000,
        keterangan: prevEntry?.keterangan ?? '',
      };
    }

    const updatedReport: ProgressReport = { ...activeReport, opnameItems: nextItems };
    const nextReports = reportsAsc.map((r) => (r.id === activeReport.id ? updatedReport : r));
    const nextComp = computeWeekOpname(rabItems, nextReports, updatedReport);
    const roundedActual = Math.min(100, Math.round(nextComp.totalProgSdIni * 100) / 100);

    onUpdateReport(activeReport.id, {
      opnameItems: nextItems,
      actualPct: roundedActual,
    });
  };

  const commitItemNote = (itemId: string, note: string) => {
    if (!activeReport) return;
    const prevItems = activeReport.opnameItems ?? {};
    const prevEntry = prevItems[itemId];
    const nextItems: NonNullable<ProgressReport['opnameItems']> = { ...prevItems };
    const trimmed = note.trim();

    if (!trimmed && (!prevEntry || prevEntry.volMingguIni <= 0)) {
      delete nextItems[itemId];
    } else {
      nextItems[itemId] = {
        volMingguIni: prevEntry?.volMingguIni ?? 0,
        keterangan: trimmed,
      };
    }

    onUpdateReport(activeReport.id, { opnameItems: nextItems });
  };

  const handleVolumeKeyDown = (e: KeyboardEvent<HTMLInputElement>, itemId: string) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      commitItemVolume(itemId, editingCellValue);
      setEditingCellId(null);
      const idx = flatRowIds.indexOf(itemId);
      const nextIdx = e.key === 'ArrowUp' ? idx - 1 : idx + 1;
      const nextId = flatRowIds[nextIdx];
      if (nextId) {
        window.setTimeout(() => {
          volumeInputRefs.current[nextId]?.focus();
          volumeInputRefs.current[nextId]?.select();
        }, 0);
      }
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      setEditingCellId(null);
    }
  };

  const handleUpdateHeader = (patch: {
    plannedPct?: number;
    periode?: string;
    meta?: Partial<ProgressOpnameMeta>;
  }) => {
    if (!activeReport) return;
    const nextMeta: ProgressOpnameMeta = {
      ...(activeReport.opnameMeta ?? {}),
      ...(patch.meta ?? {}),
    };
    const nextPeriode =
      patch.periode !== undefined
        ? patch.periode
        : patch.meta?.tanggalMulai || patch.meta?.tanggalSelesai
          ? formatWeekPeriod(nextMeta.tanggalMulai, nextMeta.tanggalSelesai)
          : activeReport.periode;

    onUpdateReport(activeReport.id, {
      ...(patch.plannedPct !== undefined ? { plannedPct: patch.plannedPct } : {}),
      periode: nextPeriode,
      opnameMeta: nextMeta,
    });
  };

  const handleExportXlsx = () => {
    if (rabItems.length === 0) {
      onNotify('Tambahkan item RAB terlebih dahulu sebelum mengunduh Excel.', 'warning');
      return;
    }
    if (reportsAsc.length === 0) {
      onNotify('Buat minimal 1 lembar minggu (W1) terlebih dahulu.', 'warning');
      return;
    }
    exportOpnameWorkbookXlsx(rabItems, reportsAsc, project);
    onNotify(`Workbook Excel (W1–W${reportsAsc[reportsAsc.length - 1].mingguKe} + RAB) berhasil diunduh.`);
  };

  const handleCopySummary = async () => {
    if (!activeReport) return;
    const devLabel =
      effectiveDeviationPct > 0.05
        ? 'Lebih cepat'
        : effectiveDeviationPct < -0.05
          ? 'Terlambat'
          : 'Tepat waktu';
    const topUpdated = computation.groups
      .flatMap((g) => g.rows)
      .filter((r) => r.volMingguIni > 0)
      .sort((a, b) => b.progMingguIni - a.progMingguIni)
      .slice(0, 6);

    const lines = [
      `*LAPORAN KEMAJUAN PEKERJAAN MINGGU KE-${activeReport.mingguKe}*`,
      project?.nama ? `Proyek: ${project.nama}` : 'CV Kurnia Agung Sentosa',
      activeReport.periode ? `Periode: ${activeReport.periode}` : '',
      '',
      `• Rencana Kumulatif s/d Minggu Ini: ${formatNumberID(computation.plannedPct, 2)}%`,
      `• Realisasi Kumulatif s/d Minggu Ini: ${formatNumberID(effectiveActualPct, 2)}%`,
      `• Progres Minggu Ini: +${formatNumberID(computation.totalProgMingguIni, 2)}%`,
      `• Deviasi: ${effectiveDeviationPct > 0 ? '+' : ''}${formatNumberID(effectiveDeviationPct, 2)}% (${devLabel})`,
    ];

    if (topUpdated.length > 0) {
      lines.push('', 'Pekerjaan Minggu Ini:');
      for (const row of topUpdated) {
        lines.push(
          `- ${row.item.uraian}: ${formatNumberID(row.volMingguIni, 2)} ${row.item.satuan} (${formatNumberID(row.tahapPct, 1)}%)`,
        );
      }
    }

    try {
      await navigator.clipboard.writeText(lines.filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
      onNotify(`Ringkasan W${activeReport.mingguKe} disalin (siap kirim ke WhatsApp).`);
    } catch {
      onNotify('Tidak dapat menyalin otomatis.', 'warning');
    }
  };

  const handlePrint = () => {
    const printedAt = new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });

    if (activeTab === 'RAB') {
      const bodyRows = filteredGroups
        .map((group) => {
          const itemRows = group.rows
            .map(
              (row) => `
              <tr>
                <td class="text-center mono">${escapeHtml(row.nomor)}</td>
                <td class="wrap-text">${escapeHtml(row.item.uraian)}</td>
                <td class="text-right mono">${escapeHtml(formatNumberID(row.item.volume, 2))}</td>
                <td class="text-center">${escapeHtml(row.item.satuan)}</td>
                <td class="text-right mono">${escapeHtml(formatNumberID(row.item.hargaSatuan, 2))}</td>
                <td class="text-right mono">${escapeHtml(formatNumberID(row.jumlahHarga, 2))}</td>
                <td class="text-right mono">${escapeHtml(formatNumberID(row.bobotPct, 2))}</td>
              </tr>`,
            )
            .join('');

          return `
            <tr class="group-row">
              <td class="text-center mono">${escapeHtml(group.roman)}</td>
              <td colspan="4" class="uppercase">${escapeHtml(group.kategori)}</td>
              <td class="text-right mono">${escapeHtml(formatNumberID(group.subtotalHarga, 2))}</td>
              <td class="text-right mono">${escapeHtml(formatNumberID(group.subtotalBobot, 2))}</td>
            </tr>
            ${itemRows}`;
        })
        .join('');

      const bodyHtml = `
        <div class="doc-header">
          <div class="doc-brand">CV Kurnia Agung Sentosa</div>
          <h1 class="doc-title doc-title-plain">Rekapitulasi Rencana Anggaran Biaya (RAB) &amp; Bobot</h1>
          <p class="doc-subtitle">${escapeHtml(project?.nama || 'CV Kurnia Agung Sentosa')}${project?.lokasi ? ` · ${escapeHtml(project.lokasi)}` : ''} · ${rabItems.length} item pekerjaan · ${computation.groups.length} divisi</p>
        </div>
        <table class="data-table rab-table">
          <thead>
            <tr>
              <th style="width: 36px;">NO.</th>
              <th class="text-left">URAIAN PEKERJAAN</th>
              <th style="width: 72px;">VOLUME</th>
              <th style="width: 58px;">SATUAN</th>
              <th style="width: 102px;">HARGA SATUAN (Rp.)</th>
              <th style="width: 112px;">JUMLAH HARGA (Rp.)</th>
              <th style="width: 68px;">BOBOT (%)</th>
            </tr>
          </thead>
          <tbody>
            ${bodyRows}
            <tr class="total-row">
              <td></td>
              <td colspan="4" class="uppercase text-center">Jumlah Total</td>
              <td class="text-right mono">${escapeHtml(formatNumberID(computation.grandTotalHarga, 2))}</td>
              <td class="text-right mono">${escapeHtml(formatNumberID(computation.grandTotalBobot, 2))}</td>
            </tr>
          </tbody>
        </table>
        <div class="print-footer">
          <span>CV Kurnia Agung Sentosa — Dokumen Rekapitulasi RAB</span>
          <span>Dicetak pada ${escapeHtml(printedAt)}</span>
        </div>`;

      setPrintPreview({
        title: `Rekapitulasi RAB — ${project?.nama || 'CV Kurnia Agung Sentosa'}`,
        subtitle: `A4 Lanskap · ${rabItems.length} item pekerjaan · ${computation.groups.length} divisi`,
        orientation: 'landscape',
        marginMm: 10,
        bodyHtml,
        onDownloadPdf: () =>
          downloadRabPdf({
            project,
            groups: filteredGroups,
            computation,
            totalItemsCount: rabItems.length,
          }),
      });
      return;
    }

    if (!activeReport) return;

    const periodeText =
      activeReport.periode ||
      formatWeekPeriod(effectiveMeta.tanggalMulai, effectiveMeta.tanggalSelesai) ||
      '-';
    const durasiText = displayDuration > 0 ? `${displayDuration} Hari Kalender` : '-';
    const noOkText = effectiveMeta.noOk || project?.kode || '-';
    const tglOkText = effectiveMeta.tanggalOk ? formatLongDateID(effectiveMeta.tanggalOk) : '-';

    const bodyRows = filteredGroups
      .map((group) => {
        const itemRows = group.rows
          .map(
            (row) => `
            <tr>
              <td class="text-center mono">${escapeHtml(row.nomor)}</td>
              <td class="wrap-text">${escapeHtml(row.item.uraian)}</td>
              <td class="text-right mono">${escapeHtml(formatNumberID(row.item.volume, 2))}</td>
              <td class="text-center">${escapeHtml(row.item.satuan)}</td>
              <td class="text-right mono">${escapeHtml(formatNumberID(row.jumlahHarga, 2))}</td>
              <td class="text-right mono">${escapeHtml(formatNumberID(row.bobotPct, 2))}</td>
              <td class="text-right mono">${row.volSdLalu > 0 ? escapeHtml(formatNumberID(row.volSdLalu, 2)) : '-'}</td>
              <td class="text-right mono col-this-week" style="font-weight:700;">${row.volMingguIni > 0 ? escapeHtml(formatNumberID(row.volMingguIni, 2)) : '-'}</td>
              <td class="text-right mono">${row.volSdIni > 0 ? escapeHtml(formatNumberID(row.volSdIni, 2)) : '-'}</td>
              <td class="text-right mono">${row.tahapPct > 0 ? escapeHtml(formatNumberID(row.tahapPct, 2)) : '-'}</td>
              <td class="text-right mono">${row.progSdLalu > 0 ? escapeHtml(formatNumberID(row.progSdLalu, 2)) : '-'}</td>
              <td class="text-right mono col-this-week">${row.progMingguIni > 0 ? escapeHtml(formatNumberID(row.progMingguIni, 2)) : '-'}</td>
              <td class="text-right mono" style="font-weight:700;">${row.progSdIni > 0 ? escapeHtml(formatNumberID(row.progSdIni, 2)) : '-'}</td>
              <td class="wrap-text">${escapeHtml(row.keterangan || '')}</td>
            </tr>`,
          )
          .join('');

        return `
          <tr class="group-row">
            <td class="text-center mono">${escapeHtml(group.roman)}</td>
            <td colspan="3" class="uppercase">${escapeHtml(group.kategori)}</td>
            <td class="text-right mono">${escapeHtml(formatNumberID(group.subtotalHarga, 2))}</td>
            <td class="text-right mono">${escapeHtml(formatNumberID(group.subtotalBobot, 2))}</td>
            <td colspan="4"></td>
            <td class="text-right mono">${group.subtotalProgSdLalu > 0 ? escapeHtml(formatNumberID(group.subtotalProgSdLalu, 2)) : '-'}</td>
            <td class="text-right mono col-this-week">${group.subtotalProgMingguIni > 0 ? escapeHtml(formatNumberID(group.subtotalProgMingguIni, 2)) : '-'}</td>
            <td class="text-right mono">${group.subtotalProgSdIni > 0 ? escapeHtml(formatNumberID(group.subtotalProgSdIni, 2)) : '-'}</td>
            <td></td>
          </tr>
          ${itemRows}`;
      })
      .join('');

    const emptyRow =
      filteredGroups.length === 0
        ? `<tr><td colspan="14" class="text-center" style="padding:14px;">Tidak ada item pekerjaan yang cocok dengan filter.</td></tr>`
        : '';

    const photosHtml =
      activeReport.dokumentasi && activeReport.dokumentasi.length > 0
        ? `
        <div class="page-break">
          <div class="doc-header">
            <div class="doc-brand">CV Kurnia Agung Sentosa</div>
            <h2 class="doc-title doc-title-plain" style="font-size:13.5px;">Lampiran Dokumentasi Foto — Minggu ke-${activeReport.mingguKe}</h2>
            <p class="doc-subtitle">${escapeHtml(project?.nama || 'CV Kurnia Agung Sentosa')} · ${escapeHtml(periodeText)} · ${activeReport.dokumentasi.length} foto</p>
          </div>
          <div class="photo-grid">
            ${activeReport.dokumentasi
              .map(
                (photo) => `
                <div class="photo-card">
                  <div class="photo-frame">
                    <img src="${escapeHtml(photo.dataUrl)}" alt="${escapeHtml(photo.judul)}" />
                  </div>
                  <div class="photo-meta">
                    <div class="photo-kicker mono">W${activeReport.mingguKe} · ${escapeHtml(photo.tahap)}${photo.lokasi ? ` · ${escapeHtml(photo.lokasi)}` : ''}</div>
                    <p class="photo-title">${escapeHtml(photo.judul)}</p>
                    ${photo.keterangan ? `<p class="photo-desc">${escapeHtml(photo.keterangan)}</p>` : ''}
                  </div>
                </div>`,
              )
              .join('')}
          </div>
        </div>`
        : '';

    const bodyHtml = `
      <div class="doc-header">
        <div class="doc-brand">CV Kurnia Agung Sentosa</div>
        <h1 class="doc-title">Laporan Kemajuan Pekerjaan Minggu ke - ${activeReport.mingguKe}</h1>
        <div class="meta-grid">
          <div>
            <div class="meta-row">
              <span class="meta-label">NAMA PEKERJAAN</span><span>:</span>
              <span class="meta-val uppercase">${escapeHtml(project?.nama || 'Proyek CV Kurnia Agung Sentosa')}</span>
            </div>
            <div class="meta-row">
              <span class="meta-label">LOKASI PEKERJAAN</span><span>:</span>
              <span class="meta-val uppercase">${escapeHtml(project?.lokasi || '-')}</span>
            </div>
            <div class="meta-row">
              <span class="meta-label">KONTRAKTOR</span><span>:</span>
              <span class="meta-val">CV Kurnia Agung Sentosa</span>
            </div>
          </div>
          <div>
            <div class="meta-row">
              <span class="meta-label">TANGGAL</span><span>:</span>
              <span class="meta-val">${escapeHtml(periodeText)}</span>
            </div>
            <div class="meta-row">
              <span class="meta-label">DURASI PEKERJAAN</span><span>:</span>
              <span class="meta-val mono">${escapeHtml(durasiText)}</span>
            </div>
            <div class="meta-row">
              <span class="meta-label">NO. OK / KONTRAK</span><span>:</span>
              <span class="meta-val mono">${escapeHtml(noOkText)}</span>
            </div>
            <div class="meta-row">
              <span class="meta-label">TANGGAL OK</span><span>:</span>
              <span class="meta-val">${escapeHtml(tglOkText)}</span>
            </div>
          </div>
        </div>
      </div>

      <table class="data-table">
        <thead>
          <tr>
            <th rowspan="2" style="width:26px;">NO.</th>
            <th rowspan="2" class="text-left" style="width:22%;">URAIAN PEKERJAAN</th>
            <th rowspan="2" style="width:46px;">VOLUME</th>
            <th rowspan="2" style="width:36px;">SAT.</th>
            <th rowspan="2" style="width:74px;">JUMLAH HARGA<br/>(Rp.)</th>
            <th rowspan="2" style="width:42px;">BOBOT<br/>(%)</th>
            <th colspan="3">VOLUME</th>
            <th rowspan="2" style="width:50px;">Tahap<br/>Selesai (%)</th>
            <th colspan="3">PROGRES PEKERJAAN (%)</th>
            <th rowspan="2" class="text-left" style="width:12%;">KETERANGAN</th>
          </tr>
          <tr>
            <th style="width:44px;">s/d mg<br/>lalu</th>
            <th class="col-this-week" style="width:46px;">minggu<br/>ini</th>
            <th style="width:44px;">s/d mg<br/>ini</th>
            <th style="width:42px;">s/d mg<br/>lalu</th>
            <th class="col-this-week" style="width:42px;">minggu<br/>ini</th>
            <th style="width:42px;">s/d mg<br/>ini</th>
          </tr>
        </thead>
        <tbody>
          ${bodyRows}
          ${emptyRow}
          <tr class="total-row">
            <td></td>
            <td class="text-center uppercase">JUMLAH</td>
            <td></td>
            <td></td>
            <td class="text-right mono">${escapeHtml(formatNumberID(computation.grandTotalHarga, 2))}</td>
            <td class="text-right mono">${escapeHtml(formatNumberID(computation.grandTotalBobot, 2))}</td>
            <td colspan="4"></td>
            <td class="text-right mono">${computation.totalProgSdLalu > 0 ? escapeHtml(formatNumberID(computation.totalProgSdLalu, 2)) : '-'}</td>
            <td class="text-right mono col-this-week">${computation.totalProgMingguIni > 0 ? escapeHtml(formatNumberID(computation.totalProgMingguIni, 2)) : '-'}</td>
            <td class="text-right mono">${escapeHtml(formatNumberID(effectiveActualPct, 2))}</td>
            <td></td>
          </tr>
        </tbody>
      </table>

      <div class="summary-wrap">
        <div class="summary-box">
          <div class="summary-row">
            <span>Rencana Komulatif Progres s/d Minggu ini</span><span>=</span>
            <span class="text-right mono">${escapeHtml(formatNumberID(computation.plannedPct, 2))}</span><span>%</span>
          </div>
          <div class="summary-row">
            <span>Realisasi Komulatif Progres s/d Minggu ini</span><span>=</span>
            <span class="text-right mono" style="font-weight:700;">${escapeHtml(formatNumberID(effectiveActualPct, 2))}</span><span>%</span>
          </div>
          <div class="summary-row dev-row">
            <span>Deviasi ( Positif / Negatif )</span><span>=</span>
            <span class="text-right mono ${effectiveDeviationPct >= -0.05 ? 'dev-pos' : 'dev-neg'}">${effectiveDeviationPct > 0 ? '+' : ''}${escapeHtml(formatNumberID(effectiveDeviationPct, 2))}</span><span>%</span>
          </div>
        </div>

        <div class="signatures">
          <div>
            <div class="sig-role">Dibuat Oleh :</div>
            <div class="sig-space"></div>
            <div class="sig-name">${escapeHtml(effectiveMeta.dibuatOleh || activeReport.pelapor || '..............................')}</div>
          </div>
          <div>
            <div class="sig-role">Disetujui Oleh :</div>
            <div class="sig-space"></div>
            <div class="sig-name">${escapeHtml(effectiveMeta.disetujuiOleh || '..............................')}</div>
          </div>
        </div>
      </div>

      ${photosHtml}

      <div class="print-footer">
        <span>CV Kurnia Agung Sentosa — Laporan Kemajuan Mingguan W${activeReport.mingguKe}</span>
        <span>Dicetak pada ${escapeHtml(printedAt)}</span>
      </div>
    `;

    setPrintPreview({
      title: `Laporan Kemajuan Minggu ke-${activeReport.mingguKe} — ${project?.nama || 'CV Kurnia Agung Sentosa'}`,
      subtitle: `A4 Lanskap · ${periodeText} · 14 kolom opname${activeReport.dokumentasi?.length ? ` + ${activeReport.dokumentasi.length} foto` : ''}`,
      orientation: 'landscape',
      marginMm: 8,
      bodyHtml,
      onDownloadPdf: () =>
        downloadOpnamePdf({
          project,
          report: activeReport,
          meta: effectiveMeta,
          displayDuration,
          groups: filteredGroups,
          computation,
          effectiveActualPct,
          effectiveDeviationPct,
        }),
    });
  };

  if (rabItems.length === 0) {
    return (
      <div className="kas-card rounded-xl p-10 flex flex-col items-center justify-center text-center">
        <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mb-3.5">
          <FileSpreadsheet className="w-6 h-6 text-amber-400" />
        </div>
        <h2 className="font-display font-semibold text-lg text-white">
          Belum Ada Item RAB untuk Format Opname Excel
        </h2>
        <p className="text-sm text-slate-400 mt-1.5 max-w-md">
          Tabel kemajuan mingguan (W1, W2, dst.) otomatis menarik daftar pekerjaan, volume kontrak, harga satuan, dan bobot (%) dari modul <strong>RAB</strong>.
        </p>
        {onNavigateRab && (
          <button
            type="button"
            onClick={onNavigateRab}
            className="mt-5 inline-flex items-center gap-1.5 h-10 px-4 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04] cursor-pointer"
          >
            Buka / Impor RAB Terlebih Dahulu
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari uraian pekerjaan..."
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>

          <div className="relative inline-flex items-center">
            <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-9 pl-8 pr-7 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A] cursor-pointer"
            >
              <option value="ALL">Semua Divisi ({categoriesList.length})</option>
              {categoriesList.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {activeTab !== 'RAB' && (
            <button
              type="button"
              onClick={() => setOnlyRemaining((v) => !v)}
              className={`h-9 px-3 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                onlyRemaining
                  ? 'bg-amber-500/15 border-amber-500/60 text-amber-300'
                  : 'bg-[#0A1829] border-[#1E3552] text-slate-300 hover:text-white'
              }`}
            >
              {onlyRemaining ? 'Tampil: Belum 100%' : 'Sisa Saja'}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activeReport && (
            <>
              <button
                type="button"
                onClick={() => setEditingHeader((v) => !v)}
                className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  editingHeader
                    ? 'bg-sky-500/15 border-sky-400/60 text-sky-300'
                    : 'bg-[#0B1728] border-[#243E61] text-slate-200 hover:border-sky-400/60'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
                Header &amp; Rencana
              </button>
              <button
                type="button"
                onClick={handleCopySummary}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-sky-400/60 cursor-pointer whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Disalin' : 'Salin WA'}
              </button>
              {onOpenDocs && (
                <button
                  type="button"
                  onClick={() => onOpenDocs(activeReport.id)}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Foto ({(activeReport.dokumentasi ?? []).length})
                </button>
              )}
            </>
          )}
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-sky-400/60 cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak
          </button>
          <button
            type="button"
            onClick={handleExportXlsx}
            disabled={reportsAsc.length === 0}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 cursor-pointer whitespace-nowrap disabled:opacity-40"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={handleAddNextWeek}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah Minggu
          </button>
        </div>
      </div>

      {/* Main Sheet Container (Dark Navy on screen, crisp classic Excel look on print) */}
      <div className="kas-card rounded-xl overflow-hidden print:overflow-visible print:bg-white print:text-black print:border-black print:rounded-none print:shadow-none">
        {activeTab === 'RAB' ? (
          <div className="p-5 print:p-2">
            <div className="text-center border-b border-[#1B2F4A] pb-4 mb-4 print:border-black">
              <h2 className="font-display font-bold text-base sm:text-lg text-white tracking-wide uppercase print:text-black">
                REKAPITULASI RENCANA ANGGARAN BIAYA (RAB) &amp; BOBOT
              </h2>
              <p className="text-xs text-slate-400 mt-1 print:text-slate-700">
                {project?.nama || 'CV Kurnia Agung Sentosa'} · {rabItems.length} item pekerjaan · {computation.groups.length} divisi
              </p>
            </div>

            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full border-collapse text-[12px] min-w-[820px] print:min-w-0 print:text-[10px]">
                <thead>
                  <tr className="bg-[#122640] text-slate-100 border border-[#243E61] print:bg-blue-100 print:text-black print:border-black">
                    <th className="py-2.5 px-2.5 border border-[#243E61] print:border-black text-center w-12">NO.</th>
                    <th className="py-2.5 px-3 border border-[#243E61] print:border-black text-left">URAIAN PEKERJAAN</th>
                    <th className="py-2.5 px-2.5 border border-[#243E61] print:border-black text-right w-24">VOLUME</th>
                    <th className="py-2.5 px-2 border border-[#243E61] print:border-black text-center w-20">SATUAN</th>
                    <th className="py-2.5 px-3 border border-[#243E61] print:border-black text-right w-32">HARGA SATUAN</th>
                    <th className="py-2.5 px-3 border border-[#243E61] print:border-black text-right w-36">JUMLAH HARGA (Rp.)</th>
                    <th className="py-2.5 px-2.5 border border-[#243E61] print:border-black text-right w-24">BOBOT (%)</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredGroups.map((group) => (
                    <GroupRabRows key={group.kategori} group={group} />
                  ))}
                  <tr className="bg-[#0B1728] font-bold text-white border-t-2 border-amber-500/60 print:bg-slate-100 print:text-black print:border-black">
                    <td className="py-2.5 px-2.5 border border-[#1E3552] print:border-black" />
                    <td className="py-2.5 px-3 border border-[#1E3552] print:border-black uppercase">Jumlah Total</td>
                    <td className="py-2.5 px-2.5 border border-[#1E3552] print:border-black" />
                    <td className="py-2.5 px-2 border border-[#1E3552] print:border-black" />
                    <td className="py-2.5 px-3 border border-[#1E3552] print:border-black" />
                    <td className="py-2.5 px-3 border border-[#1E3552] print:border-black text-right font-mono tabular-nums text-amber-300 print:text-black">
                      {formatNumberID(computation.grandTotalHarga, 2)}
                    </td>
                    <td className="py-2.5 px-2.5 border border-[#1E3552] print:border-black text-right font-mono tabular-nums text-emerald-400 print:text-black">
                      {formatNumberID(computation.grandTotalBobot, 2)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {reportsAsc.length === 0 && (
              <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg bg-[#081322] border border-[#1B314E] p-4 print:hidden">
                <p className="text-xs text-slate-300">
                  RAB sudah siap dengan total bobot <strong>{formatPercentID(computation.grandTotalBobot, 2)}</strong>. Buat lembar <strong>W1 (Minggu ke-1)</strong> untuk mulai mengisi opname volume mingguan.
                </p>
                <button
                  type="button"
                  onClick={handleAddNextWeek}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Buat Minggu ke-1 (W1)
                </button>
              </div>
            )}
          </div>
        ) : activeReport ? (
          <div>
            {/* Excel-style Formal Header Block */}
            <div className="p-4 sm:p-5 border-b border-[#1B2F4A] bg-[#081424] print:bg-white print:border-black print:p-2">
              <div className="flex items-start justify-between gap-4 mb-3">
                <div className="w-10 hidden sm:block print:hidden" />
                <h2 className="flex-1 text-center font-display font-bold text-base sm:text-lg text-white underline underline-offset-4 tracking-wide uppercase print:text-black">
                  LAPORAN KEMAJUAN PEKERJAAN MINGGU KE - {activeReport.mingguKe}
                </h2>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(activeReport)}
                  className="p-1.5 rounded-md text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer print:hidden"
                  title={`Hapus lembar W${activeReport.mingguKe}`}
                  aria-label={`Hapus Minggu ${activeReport.mingguKe}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-1.5 text-[12px] print:grid-cols-2 print:text-[10.5px]">
                <div className="space-y-1">
                  <div className="flex gap-2">
                    <span className="w-36 shrink-0 text-slate-400 print:text-slate-700">NAMA PEKERJAAN</span>
                    <span className="text-slate-500">:</span>
                    <span className="font-semibold text-white uppercase print:text-black">
                      {project?.nama || 'Proyek CV Kurnia Agung Sentosa'}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <span className="w-36 shrink-0 text-slate-400 print:text-slate-700">LOKASI PEKERJAAN</span>
                    <span className="text-slate-500">:</span>
                    <span className="text-slate-200 uppercase print:text-black">{project?.lokasi || '-'}</span>
                  </div>
                  <div className="flex gap-2">
                    <span className="w-36 shrink-0 text-slate-400 print:text-slate-700">KONTRAKTOR</span>
                    <span className="text-slate-500">:</span>
                    <span className="font-medium text-amber-300 print:text-black">CV Kurnia Agung Sentosa</span>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex gap-2">
                    <span className="w-36 shrink-0 text-slate-400 print:text-slate-700">TANGGAL</span>
                    <span className="text-slate-500">:</span>
                    <span className="text-slate-200 print:text-black">
                      {activeReport.periode || formatWeekPeriod(effectiveMeta.tanggalMulai, effectiveMeta.tanggalSelesai) || '-'}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <span className="w-36 shrink-0 text-slate-400 print:text-slate-700">DURASI PEKERJAAN</span>
                    <span className="text-slate-500">:</span>
                    <span className="text-slate-200 font-mono tabular-nums print:text-black">
                      {displayDuration > 0 ? `${displayDuration} Hari Kalender` : '-'}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <span className="w-36 shrink-0 text-slate-400 print:text-slate-700">NO. OK / KONTRAK</span>
                    <span className="text-slate-500">:</span>
                    <span className="text-slate-200 font-mono print:text-black">
                      {effectiveMeta.noOk || project?.kode || '-'}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <span className="w-36 shrink-0 text-slate-400 print:text-slate-700">TANGGAL OK</span>
                    <span className="text-slate-500">:</span>
                    <span className="text-slate-200 print:text-black">
                      {effectiveMeta.tanggalOk ? formatLongDateID(effectiveMeta.tanggalOk) : '-'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Inline Metadata & Planned Target Editor */}
              {editingHeader && (
                <div className="mt-4 pt-4 border-t border-[#1B2F4A] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs print:hidden">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Rencana Komulatif s/d Minggu Ini (%)</label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      max={100}
                      value={activeReport.plannedPct}
                      onChange={(e) =>
                        handleUpdateHeader({
                          plannedPct: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-full h-8 px-2.5 rounded bg-[#0A1829] border border-[#243E61] font-mono text-sky-400 focus:outline-none focus:border-[#E8831A]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Tanggal Mulai Minggu Ini</label>
                    <input
                      type="date"
                      value={effectiveMeta.tanggalMulai ?? ''}
                      onChange={(e) => handleUpdateHeader({ meta: { tanggalMulai: e.target.value } })}
                      className="w-full h-8 px-2.5 rounded bg-[#0A1829] border border-[#243E61] text-white focus:outline-none focus:border-[#E8831A]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Tanggal Selesai Minggu Ini</label>
                    <input
                      type="date"
                      value={effectiveMeta.tanggalSelesai ?? ''}
                      onChange={(e) => handleUpdateHeader({ meta: { tanggalSelesai: e.target.value } })}
                      className="w-full h-8 px-2.5 rounded bg-[#0A1829] border border-[#243E61] text-white focus:outline-none focus:border-[#E8831A]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Durasi (Hari Kalender)</label>
                    <input
                      type="number"
                      min={1}
                      value={effectiveMeta.durasiHari ?? (displayDuration || '')}
                      onChange={(e) =>
                        handleUpdateHeader({ meta: { durasiHari: Math.max(0, Number(e.target.value) || 0) } })
                      }
                      className="w-full h-8 px-2.5 rounded bg-[#0A1829] border border-[#243E61] font-mono text-white focus:outline-none focus:border-[#E8831A]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">No. OK / Kontrak</label>
                    <input
                      type="text"
                      value={effectiveMeta.noOk ?? project?.kode ?? ''}
                      onChange={(e) => handleUpdateHeader({ meta: { noOk: e.target.value } })}
                      className="w-full h-8 px-2.5 rounded bg-[#0A1829] border border-[#243E61] text-white focus:outline-none focus:border-[#E8831A]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Tanggal OK</label>
                    <input
                      type="date"
                      value={effectiveMeta.tanggalOk ?? ''}
                      onChange={(e) => handleUpdateHeader({ meta: { tanggalOk: e.target.value } })}
                      className="w-full h-8 px-2.5 rounded bg-[#0A1829] border border-[#243E61] text-white focus:outline-none focus:border-[#E8831A]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Dibuat Oleh</label>
                    <input
                      type="text"
                      value={effectiveMeta.dibuatOleh ?? activeReport.pelapor ?? ''}
                      onChange={(e) => handleUpdateHeader({ meta: { dibuatOleh: e.target.value } })}
                      placeholder="Nama Site Manager / Pelapor"
                      className="w-full h-8 px-2.5 rounded bg-[#0A1829] border border-[#243E61] text-white focus:outline-none focus:border-[#E8831A]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Disetujui Oleh</label>
                    <input
                      type="text"
                      value={effectiveMeta.disetujuiOleh ?? ''}
                      onChange={(e) => handleUpdateHeader({ meta: { disetujuiOleh: e.target.value } })}
                      placeholder="Nama Pengawas / Owner"
                      className="w-full h-8 px-2.5 rounded bg-[#0A1829] border border-[#243E61] text-white focus:outline-none focus:border-[#E8831A]"
                    />
                  </div>
                </div>
              )}

              {/* Subtle helper hint */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 print:hidden">
                <span>
                  Klik kolom <strong className="text-amber-300">VOLUME minggu ini</strong> untuk mengisi opname (gunakan koma atau titik, tekan <strong className="text-slate-200">Enter</strong> untuk pindah baris).
                </span>
                <span className="font-mono tabular-nums">
                  {activeReport.mingguKe > 1
                    ? `Volume s/d minggu lalu otomatis ditarik dari W1–W${activeReport.mingguKe - 1}`
                    : 'Minggu pertama — semua volume awal dimulai dari 0'}
                </span>
              </div>
            </div>

            {/* Excel Hierarchical Table */}
            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full border-collapse text-[11.5px] min-w-[1160px] print:min-w-0 print:text-[8.5px]">
                <thead>
                  <tr className="bg-[#122640] text-slate-100 print:bg-[#93C5FD] print:text-black">
                    <th rowSpan={2} className="py-2 px-1.5 border border-[#243E61] print:border-black text-center w-10">
                      NO.
                    </th>
                    <th rowSpan={2} className="py-2 px-2.5 border border-[#243E61] print:border-black text-left min-w-[260px]">
                      URAIAN PEKERJAAN
                    </th>
                    <th rowSpan={2} className="py-2 px-2 border border-[#243E61] print:border-black text-right w-18">
                      VOLUME
                    </th>
                    <th rowSpan={2} className="py-2 px-1.5 border border-[#243E61] print:border-black text-center w-14">
                      SATUAN
                    </th>
                    <th rowSpan={2} className="py-2 px-2 border border-[#243E61] print:border-black text-right w-28">
                      JUMLAH HARGA
                      <br />
                      (Rp.)
                    </th>
                    <th rowSpan={2} className="py-2 px-1.5 border border-[#243E61] print:border-black text-right w-16">
                      BOBOT
                      <br />
                      (%)
                    </th>
                    <th colSpan={3} className="py-1.5 px-2 border border-[#243E61] print:border-black text-center">
                      VOLUME
                    </th>
                    <th rowSpan={2} className="py-2 px-1.5 border border-[#243E61] print:border-black text-center w-20 leading-tight">
                      Tahap
                      <br />
                      Penyelesaian
                      <br />
                      (%)
                    </th>
                    <th colSpan={3} className="py-1.5 px-2 border border-[#243E61] print:border-black text-center">
                      PROGRES PEKERJAAN (%)
                    </th>
                    <th rowSpan={2} className="py-2 px-2 border border-[#243E61] print:border-black text-left w-36">
                      KETERANGAN
                    </th>
                  </tr>
                  <tr className="bg-[#0F2138] text-slate-300 text-[10.5px] print:bg-[#93C5FD] print:text-black">
                    <th className="py-1.5 px-1.5 border border-[#243E61] print:border-black text-center w-20 font-medium leading-tight">
                      s/d
                      <br />
                      minggu lalu
                    </th>
                    <th className="py-1.5 px-1.5 border border-[#243E61] print:border-black text-center w-24 font-semibold text-amber-300 print:text-black leading-tight bg-amber-500/10">
                      minggu
                      <br />
                      ini
                    </th>
                    <th className="py-1.5 px-1.5 border border-[#243E61] print:border-black text-center w-20 font-medium leading-tight">
                      s/d
                      <br />
                      minggu ini
                    </th>
                    <th className="py-1.5 px-1.5 border border-[#243E61] print:border-black text-center w-18 font-medium leading-tight">
                      s/d
                      <br />
                      minggu lalu
                    </th>
                    <th className="py-1.5 px-1.5 border border-[#243E61] print:border-black text-center w-18 font-medium leading-tight">
                      minggu
                      <br />
                      ini
                    </th>
                    <th className="py-1.5 px-1.5 border border-[#243E61] print:border-black text-center w-18 font-medium leading-tight">
                      s/d
                      <br />
                      minggu ini
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredGroups.map((group) => (
                    <GroupOpnameRows
                      key={group.kategori}
                      group={group}
                      editingCellId={editingCellId}
                      editingCellValue={editingCellValue}
                      editingNoteId={editingNoteId}
                      editingNoteValue={editingNoteValue}
                      onStartEditVolume={(id, currentVal) => {
                        setEditingCellId(id);
                        setEditingCellValue(currentVal > 0 ? String(currentVal).replace('.', ',') : '');
                      }}
                      onChangeEditVolume={setEditingCellValue}
                      onCommitVolume={(id) => {
                        commitItemVolume(id, editingCellValue);
                        setEditingCellId(null);
                      }}
                      onVolumeKeyDown={handleVolumeKeyDown}
                      onFillRemaining={(id, remaining) => {
                        commitItemVolume(id, remaining);
                        setEditingCellId(null);
                      }}
                      onStartEditNote={(id, currentNote) => {
                        setEditingNoteId(id);
                        setEditingNoteValue(currentNote);
                      }}
                      onChangeEditNote={setEditingNoteValue}
                      onCommitNote={(id) => {
                        commitItemNote(id, editingNoteValue);
                        setEditingNoteId(null);
                      }}
                      registerInputRef={(id, el) => {
                        volumeInputRefs.current[id] = el;
                      }}
                    />
                  ))}

                  {filteredGroups.length === 0 && (
                    <tr>
                      <td colSpan={14} className="py-8 text-center text-xs text-slate-400 border border-[#1E3552]">
                        Tidak ada item pekerjaan yang cocok dengan filter pencarian.
                      </td>
                    </tr>
                  )}

                  {/* JUMLAH Row */}
                  <tr className="bg-[#0B1728] font-bold text-white border-t-2 border-amber-500/70 print:bg-slate-100 print:text-black print:border-black">
                    <td className="py-2.5 px-1.5 border border-[#243E61] print:border-black" />
                    <td className="py-2.5 px-2.5 border border-[#243E61] print:border-black text-center uppercase tracking-wider">
                      JUMLAH
                    </td>
                    <td className="py-2.5 px-2 border border-[#243E61] print:border-black" />
                    <td className="py-2.5 px-1.5 border border-[#243E61] print:border-black" />
                    <td className="py-2.5 px-2 border border-[#243E61] print:border-black text-right font-mono tabular-nums text-amber-300 print:text-black">
                      {formatNumberID(computation.grandTotalHarga, 2)}
                    </td>
                    <td className="py-2.5 px-1.5 border border-[#243E61] print:border-black text-right font-mono tabular-nums">
                      {formatNumberID(computation.grandTotalBobot, 2)}
                    </td>
                    <td colSpan={4} className="py-2.5 px-2 border border-[#243E61] print:border-black" />
                    <td className="py-2.5 px-1.5 border border-[#243E61] print:border-black text-right font-mono tabular-nums text-slate-200 print:text-black">
                      {computation.totalProgSdLalu > 0 ? formatNumberID(computation.totalProgSdLalu, 2) : '-'}
                    </td>
                    <td className="py-2.5 px-1.5 border border-[#243E61] print:border-black text-right font-mono tabular-nums text-amber-300 print:text-black">
                      {computation.totalProgMingguIni > 0 ? formatNumberID(computation.totalProgMingguIni, 2) : '-'}
                    </td>
                    <td className="py-2.5 px-1.5 border border-[#243E61] print:border-black text-right font-mono tabular-nums text-emerald-400 print:text-black">
                      {formatNumberID(effectiveActualPct, 2)}
                    </td>
                    <td className="py-2.5 px-2 border border-[#243E61] print:border-black" />
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Summary Block (Rencana / Realisasi / Deviasi) + Signatures */}
            <div className="p-5 bg-[#081322] border-t border-[#1B2F4A] print:bg-white print:border-black print:p-3">
              <div className="max-w-lg space-y-1.5 text-[12.5px] print:text-[10.5px]">
                <div className="grid grid-cols-[1fr_auto_84px_20px] gap-2 items-center">
                  <span className="text-slate-300 print:text-black">Rencana Komulatif Progres s/d Minggu ini</span>
                  <span className="text-slate-500">=</span>
                  <span className="text-right font-mono font-semibold text-sky-400 tabular-nums print:text-black">
                    {formatNumberID(computation.plannedPct, 2)}
                  </span>
                  <span className="text-slate-400 print:text-black">%</span>
                </div>
                <div className="grid grid-cols-[1fr_auto_84px_20px] gap-2 items-center">
                  <span className="text-slate-300 print:text-black">Realisasi Komulatif Progres s/d Minggu ini</span>
                  <span className="text-slate-500">=</span>
                  <span className="text-right font-mono font-bold text-emerald-400 tabular-nums print:text-black">
                    {formatNumberID(effectiveActualPct, 2)}
                  </span>
                  <span className="text-slate-400 print:text-black">%</span>
                </div>
                <div className="grid grid-cols-[1fr_auto_84px_20px] gap-2 items-center pt-1 border-t border-[#1B2F4A] print:border-black">
                  <span className="font-semibold text-white print:text-black">Deviasi ( Positif / Negatif )</span>
                  <span className="text-slate-500">=</span>
                  <span
                    className={`text-right font-mono font-bold tabular-nums print:text-black ${
                      effectiveDeviationPct >= -0.05 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {effectiveDeviationPct > 0 ? '+' : ''}
                    {formatNumberID(effectiveDeviationPct, 2)}
                  </span>
                  <span className="text-slate-400 print:text-black">%</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-8 mt-8 pt-4 text-center text-xs text-slate-300 print:text-black">
                <div>
                  <div className="text-slate-400 print:text-slate-700">Dibuat Oleh :</div>
                  <div className="h-14" />
                  <div className="font-semibold text-white underline underline-offset-4 print:text-black">
                    {effectiveMeta.dibuatOleh || activeReport.pelapor || '..............................'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400 print:text-slate-700">Disetujui Oleh :</div>
                  <div className="h-14" />
                  <div className="font-semibold text-white underline underline-offset-4 print:text-black">
                    {effectiveMeta.disetujuiOleh || '..............................'}
                  </div>
                </div>
              </div>

              {/* Lampiran Dokumentasi Foto Minggu Ini */}
              {activeReport.dokumentasi && activeReport.dokumentasi.length > 0 && (
                <div className="mt-8 pt-5 border-t border-[#1B2F4A] print:border-black print:break-before-page">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h3 className="font-display font-semibold text-sm text-white uppercase tracking-wide print:text-black">
                      Lampiran Dokumentasi Foto — Minggu ke-{activeReport.mingguKe} ({activeReport.dokumentasi.length})
                    </h3>
                    {onOpenDocs && (
                      <button
                        type="button"
                        onClick={() => onOpenDocs(activeReport.id)}
                        className="text-xs font-medium text-amber-400 hover:text-amber-300 cursor-pointer print:hidden"
                      >
                        Kelola / Tambah Foto →
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 print:grid-cols-2 print:gap-3">
                    {activeReport.dokumentasi.map((photo) => (
                      <div
                        key={photo.id}
                        className="rounded-lg overflow-hidden border border-[#1E3552] bg-[#060E1A] print:bg-white print:border-black print:rounded-none print:break-inside-avoid"
                      >
                        <img
                          src={photo.dataUrl}
                          alt={photo.judul}
                          className="w-full aspect-[4/3] object-cover"
                        />
                        <div className="p-2 text-[11px] space-y-0.5 print:text-black">
                          <div className="font-semibold text-white truncate print:text-black">
                            {photo.judul}
                          </div>
                          <div className="text-slate-400 truncate print:text-slate-700">
                            {photo.tahap}
                            {photo.lokasi ? ` · ${photo.lokasi}` : ''}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : null}

        {/* Excel-style Bottom Sheet Tabs Bar (W1, W2, ..., W14, + Minggu, RAB) */}
        <div className="flex items-center gap-1 overflow-x-auto px-2 py-2 bg-[#050C17] border-t border-[#1B2F4A] print:hidden">
          {weekTabStats.map(({ rep, isBehind, dev }) => {
            const isActive = activeTab === rep.id;
            const tabClasses = isActive
              ? 'bg-white text-[#0B1728] font-bold shadow-sm border-b-2 border-[#E8831A]'
              : isBehind
                ? 'bg-rose-600/85 text-white hover:bg-rose-500 font-semibold'
                : 'bg-emerald-600/85 text-white hover:bg-emerald-500 font-semibold';
            return (
              <button
                key={rep.id}
                type="button"
                onClick={() => {
                  setEditingCellId(null);
                  setEditingNoteId(null);
                  setActiveTab(rep.id);
                }}
                title={`Minggu ke-${rep.mingguKe} · Deviasi ${dev > 0 ? '+' : ''}${formatNumberID(dev, 2)}%`}
                className={`h-7 px-3 rounded-t-md rounded-b-sm text-[11.5px] font-mono cursor-pointer transition-colors whitespace-nowrap shrink-0 ${tabClasses}`}
              >
                W{rep.mingguKe}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              setEditingCellId(null);
              setEditingNoteId(null);
              setActiveTab('RAB');
            }}
            className={`h-7 px-3 rounded-t-md rounded-b-sm text-[11.5px] font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'RAB'
                ? 'bg-white text-[#0B1728] border-b-2 border-[#3B82F6]'
                : 'bg-sky-600/85 text-white hover:bg-sky-500'
            }`}
          >
            RAB
          </button>

          <button
            type="button"
            onClick={handleAddNextWeek}
            title="Tambah minggu berikutnya"
            className="h-7 px-2.5 ml-1 rounded-md border border-dashed border-[#2C4B73] text-slate-300 hover:text-amber-300 hover:border-amber-400/70 inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Minggu
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Lembar Mingguan"
        itemName={deleteTarget ? `Minggu ke-${deleteTarget.mingguKe} (W${deleteTarget.mingguKe})` : ''}
        description="Volume kumulatif minggu setelahnya akan dihitung ulang otomatis."
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteReport(deleteTarget.id);
            onNotify(`Lembar W${deleteTarget.mingguKe} berhasil dihapus.`, 'info');
          }
          setDeleteTarget(null);
        }}
      />

      <PrintPreviewModal
        payload={printPreview}
        onClose={() => setPrintPreview(null)}
        onNotify={onNotify}
      />
    </div>
  );
}

/* Sub-component: RAB summary rows grouped by Roman category */
function GroupRabRows({
  group,
}: {
  group: ReturnType<typeof computeWeekOpname>['groups'][number];
}) {
  return (
    <>
      <tr className="bg-[#0F233C] text-white font-semibold print:bg-slate-200 print:text-black">
        <td className="py-2 px-2.5 border border-[#1E3552] print:border-black text-center font-mono">
          {group.roman}
        </td>
        <td className="py-2 px-3 border border-[#1E3552] print:border-black uppercase tracking-wide" colSpan={4}>
          {group.kategori}
        </td>
        <td className="py-2 px-3 border border-[#1E3552] print:border-black text-right font-mono tabular-nums text-amber-300 print:text-black">
          {formatNumberID(group.subtotalHarga, 2)}
        </td>
        <td className="py-2 px-2.5 border border-[#1E3552] print:border-black text-right font-mono tabular-nums">
          {formatNumberID(group.subtotalBobot, 2)}
        </td>
      </tr>
      {group.rows.map((row) => (
        <tr key={row.item.id} className="hover:bg-[#0E2036] transition-colors">
          <td className="py-1.5 px-2.5 border border-[#182E49] print:border-black text-center text-slate-400 font-mono print:text-black">
            {row.nomor}
          </td>
          <td className="py-1.5 px-3 border border-[#182E49] print:border-black text-slate-200 print:text-black">
            {row.item.uraian}
          </td>
          <td className="py-1.5 px-2.5 border border-[#182E49] print:border-black text-right font-mono tabular-nums text-slate-200 print:text-black">
            {formatNumberID(row.item.volume, 2)}
          </td>
          <td className="py-1.5 px-2 border border-[#182E49] print:border-black text-center text-slate-300 print:text-black">
            {row.item.satuan}
          </td>
          <td className="py-1.5 px-3 border border-[#182E49] print:border-black text-right font-mono tabular-nums text-slate-300 print:text-black">
            {formatNumberID(row.item.hargaSatuan, 2)}
          </td>
          <td className="py-1.5 px-3 border border-[#182E49] print:border-black text-right font-mono tabular-nums text-slate-100 print:text-black">
            {formatNumberID(row.jumlahHarga, 2)}
          </td>
          <td className="py-1.5 px-2.5 border border-[#182E49] print:border-black text-right font-mono tabular-nums text-sky-400 print:text-black">
            {formatNumberID(row.bobotPct, 2)}
          </td>
        </tr>
      ))}
    </>
  );
}

/* Sub-component: Editable Opname rows grouped by Roman category */
function GroupOpnameRows({
  group,
  editingCellId,
  editingCellValue,
  editingNoteId,
  editingNoteValue,
  onStartEditVolume,
  onChangeEditVolume,
  onCommitVolume,
  onVolumeKeyDown,
  onFillRemaining,
  onStartEditNote,
  onChangeEditNote,
  onCommitNote,
  registerInputRef,
}: {
  group: ReturnType<typeof computeWeekOpname>['groups'][number];
  editingCellId: string | null;
  editingCellValue: string;
  editingNoteId: string | null;
  editingNoteValue: string;
  onStartEditVolume: (id: string, currentVal: number) => void;
  onChangeEditVolume: (val: string) => void;
  onCommitVolume: (id: string) => void;
  onVolumeKeyDown: (e: KeyboardEvent<HTMLInputElement>, id: string) => void;
  onFillRemaining: (id: string, remaining: number) => void;
  onStartEditNote: (id: string, currentNote: string) => void;
  onChangeEditNote: (val: string) => void;
  onCommitNote: (id: string) => void;
  registerInputRef: (id: string, el: HTMLInputElement | null) => void;
}) {
  return (
    <>
      <tr className="bg-[#0F233C] text-white font-semibold print:bg-slate-200 print:text-black">
        <td className="py-1.5 px-1.5 border border-[#1E3552] print:border-black text-center font-mono">
          {group.roman}
        </td>
        <td colSpan={3} className="py-1.5 px-2.5 border border-[#1E3552] print:border-black uppercase tracking-wide">
          {group.kategori}
        </td>
        <td className="py-1.5 px-2 border border-[#1E3552] print:border-black text-right font-mono tabular-nums text-slate-200 print:text-black">
          {formatNumberID(group.subtotalHarga, 2)}
        </td>
        <td className="py-1.5 px-1.5 border border-[#1E3552] print:border-black text-right font-mono tabular-nums text-slate-200 print:text-black">
          {formatNumberID(group.subtotalBobot, 2)}
        </td>
        <td colSpan={4} className="py-1.5 px-1.5 border border-[#1E3552] print:border-black" />
        <td className="py-1.5 px-1.5 border border-[#1E3552] print:border-black text-right font-mono tabular-nums text-slate-300 print:text-black">
          {group.subtotalProgSdLalu > 0 ? formatNumberID(group.subtotalProgSdLalu, 2) : '-'}
        </td>
        <td className="py-1.5 px-1.5 border border-[#1E3552] print:border-black text-right font-mono tabular-nums text-amber-300 print:text-black">
          {group.subtotalProgMingguIni > 0 ? formatNumberID(group.subtotalProgMingguIni, 2) : '-'}
        </td>
        <td className="py-1.5 px-1.5 border border-[#1E3552] print:border-black text-right font-mono tabular-nums text-emerald-400 print:text-black">
          {group.subtotalProgSdIni > 0 ? formatNumberID(group.subtotalProgSdIni, 2) : '-'}
        </td>
        <td className="py-1.5 px-2 border border-[#1E3552] print:border-black" />
      </tr>

      {group.rows.map((row) => {
        const isEditingVol = editingCellId === row.item.id;
        const isEditingNote = editingNoteId === row.item.id;
        const remaining = Math.max(0, Math.round((row.item.volume - row.volSdLalu) * 1000) / 1000);
        const isDone = row.tahapPct >= 99.99;

        return (
          <tr
            key={row.item.id}
            className="group hover:bg-[#0D1E34] transition-colors print:hover:bg-transparent"
          >
            <td className="py-1 px-1.5 border border-[#182E49] print:border-black text-center font-mono text-slate-400 print:text-black">
              {row.nomor}
            </td>
            <td className="py-1 px-2.5 border border-[#182E49] print:border-black text-slate-200 leading-snug print:text-black">
              {row.item.uraian}
            </td>
            <td className="py-1 px-2 border border-[#182E49] print:border-black text-right font-mono tabular-nums text-slate-200 print:text-black">
              {formatNumberID(row.item.volume, 2)}
            </td>
            <td className="py-1 px-1.5 border border-[#182E49] print:border-black text-center text-slate-300 print:text-black">
              {row.item.satuan}
            </td>
            <td className="py-1 px-2 border border-[#182E49] print:border-black text-right font-mono tabular-nums text-slate-300 print:text-black">
              {formatNumberID(row.jumlahHarga, 2)}
            </td>
            <td className="py-1 px-1.5 border border-[#182E49] print:border-black text-right font-mono tabular-nums text-sky-400 print:text-black">
              {formatNumberID(row.bobotPct, 2)}
            </td>
            <td className="py-1 px-1.5 border border-[#182E49] print:border-black text-right font-mono tabular-nums text-slate-400 print:text-black">
              {row.volSdLalu > 0 ? formatNumberID(row.volSdLalu, 2) : '-'}
            </td>

            {/* Editable VOLUME minggu ini cell */}
            <td
              className={`p-0 border border-[#182E49] print:border-black relative ${
                row.isOverVolume
                  ? 'bg-rose-500/15'
                  : row.volMingguIni > 0
                    ? 'bg-amber-500/12'
                    : 'bg-[#09182B]/70'
              } print:bg-transparent`}
            >
              <span className="hidden print:block px-1.5 py-1 text-right font-mono tabular-nums font-semibold text-black">
                {row.volMingguIni > 0 ? formatNumberID(row.volMingguIni, 2) : '-'}
              </span>
              <div className="flex items-center print:hidden">
                <input
                  ref={(el) => registerInputRef(row.item.id, el)}
                  type="text"
                  inputMode="decimal"
                  aria-label={`Volume minggu ini ${row.item.uraian}`}
                  value={
                    isEditingVol
                      ? editingCellValue
                      : row.volMingguIni > 0
                        ? formatNumberID(row.volMingguIni, 2)
                        : ''
                  }
                  placeholder="-"
                  onFocus={() => onStartEditVolume(row.item.id, row.volMingguIni)}
                  onChange={(e) => onChangeEditVolume(e.target.value)}
                  onBlur={() => {
                    if (isEditingVol) onCommitVolume(row.item.id);
                  }}
                  onKeyDown={(e) => onVolumeKeyDown(e, row.item.id)}
                  className="w-full h-7 px-1.5 bg-transparent text-right font-mono tabular-nums text-amber-300 font-semibold placeholder:text-slate-600 focus:outline-none focus:bg-[#132C4A] focus:ring-1 focus:ring-inset focus:ring-[#E8831A]"
                />
                {remaining > 0 && Math.abs(row.volMingguIni - remaining) > 0.001 && (
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onFillRemaining(row.item.id, remaining);
                    }}
                    title={`Isi sisa volume (${formatNumberID(remaining, 2)} ${row.item.satuan}) agar 100%`}
                    className="hidden group-hover:inline-flex items-center px-1 h-5 mr-0.5 rounded bg-emerald-500/20 text-[9.5px] font-semibold text-emerald-300 hover:bg-emerald-500/35 cursor-pointer shrink-0"
                  >
                    100%
                  </button>
                )}
              </div>
            </td>

            <td
              className={`py-1 px-1.5 border border-[#182E49] print:border-black text-right font-mono tabular-nums ${
                row.isOverVolume ? 'text-rose-400 font-semibold' : 'text-slate-200'
              } print:text-black`}
              title={row.isOverVolume ? 'Melebihi volume kontrak RAB' : undefined}
            >
              {row.volSdIni > 0 ? formatNumberID(row.volSdIni, 2) : '-'}
            </td>
            <td
              className={`py-1 px-1.5 border border-[#182E49] print:border-black text-right font-mono tabular-nums ${
                isDone
                  ? 'text-emerald-400 font-semibold'
                  : row.tahapPct > 0
                    ? 'text-amber-300'
                    : 'text-slate-500'
              } print:text-black`}
            >
              {row.tahapPct > 0 ? formatNumberID(row.tahapPct, 2) : '-'}
            </td>
            <td className="py-1 px-1.5 border border-[#182E49] print:border-black text-right font-mono tabular-nums text-slate-400 print:text-black">
              {row.progSdLalu > 0 ? formatNumberID(row.progSdLalu, 2) : '-'}
            </td>
            <td className="py-1 px-1.5 border border-[#182E49] print:border-black text-right font-mono tabular-nums text-amber-300 print:text-black">
              {row.progMingguIni > 0 ? formatNumberID(row.progMingguIni, 2) : '-'}
            </td>
            <td className="py-1 px-1.5 border border-[#182E49] print:border-black text-right font-mono tabular-nums text-emerald-400 font-medium print:text-black">
              {row.progSdIni > 0 ? formatNumberID(row.progSdIni, 2) : '-'}
            </td>

            {/* Editable KETERANGAN cell */}
            <td className="p-0 border border-[#182E49] print:border-black">
              <span className="hidden print:block px-1.5 py-1 text-[8.5px] text-black whitespace-pre-wrap break-words">
                {row.keterangan || ''}
              </span>
              <input
                type="text"
                aria-label={`Keterangan ${row.item.uraian}`}
                value={isEditingNote ? editingNoteValue : row.keterangan}
                onFocus={() => onStartEditNote(row.item.id, row.keterangan)}
                onChange={(e) => onChangeEditNote(e.target.value)}
                onBlur={() => {
                  if (isEditingNote) onCommitNote(row.item.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    e.stopPropagation();
                    onStartEditNote(row.item.id, row.keterangan);
                    e.currentTarget.blur();
                  }
                }}
                className="w-full h-7 px-1.5 bg-transparent text-[11px] text-slate-300 focus:outline-none focus:bg-[#132C4A] focus:ring-1 focus:ring-inset focus:ring-[#E8831A] print:hidden"
              />
            </td>
          </tr>
        );
      })}
    </>
  );
}
