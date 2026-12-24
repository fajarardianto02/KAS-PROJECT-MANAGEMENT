import { ChangeEvent, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import { RabItem, WorkCategory } from '../../types';
import {
  ParsedWorkbookSheet,
  RabColumnMapping,
  autoDetectRabMapping,
  buildRabItemsFromSheet,
  downloadRabExcelTemplate,
  readExcelWorkbook,
  rebuildSheetHeaders,
} from '../../utils/excelParser';
import { formatNumberID, formatRupiah } from '../../utils/format';
import { Modal } from '../Modal';

interface ImportRabModalProps {
  open: boolean;
  onClose: () => void;
  existingCount: number;
  categories: WorkCategory[];
  onImportItems: (items: RabItem[], mode: 'replace' | 'append', fileName: string) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

const EMPTY_MAPPING: RabColumnMapping = {
  kode: -1,
  uraian: 0,
  kategori: -1,
  volume: -1,
  satuan: -1,
  hargaSatuan: -1,
  catatan: -1,
};

export function ImportRabModal({
  open,
  onClose,
  existingCount,
  categories,
  onImportItems,
  onNotify,
}: ImportRabModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [sheets, setSheets] = useState<ParsedWorkbookSheet[]>([]);
  const [selectedSheetIdx, setSelectedSheetIdx] = useState(0);
  const [fileName, setFileName] = useState('');
  const [mapping, setMapping] = useState<RabColumnMapping>(EMPTY_MAPPING);
  const [defaultCategory, setDefaultCategory] = useState<'AUTO' | WorkCategory>('AUTO');
  const [mode, setMode] = useState<'append' | 'replace'>('append');
  const [loading, setLoading] = useState(false);

  const activeSheet = sheets[selectedSheetIdx];

  const resetState = () => {
    setSheets([]);
    setSelectedSheetIdx(0);
    setFileName('');
    setMapping(EMPTY_MAPPING);
    setDefaultCategory('AUTO');
    setMode('append');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = () => {
    onClose();
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    try {
      const parsed = await readExcelWorkbook(file);
      if (parsed.length === 0) {
        onNotify('File Excel kosong atau tidak dapat dibaca.', 'warning');
        return;
      }
      setSheets(parsed);
      setSelectedSheetIdx(0);
      setFileName(file.name);
      setMapping(autoDetectRabMapping(parsed[0].headers));
      onNotify(`File "${file.name}" terbaca (${parsed.length} sheet).`, 'info');
    } catch {
      onNotify('Gagal membaca file Excel. Pastikan format .xlsx, .xls, atau .csv valid.', 'warning');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectSheet = (idx: number) => {
    setSelectedSheetIdx(idx);
    const next = sheets[idx];
    if (next) {
      setMapping(autoDetectRabMapping(next.headers));
    }
  };

  const handleHeaderRowChange = (nextRowOneBased: number) => {
    if (!activeSheet) return;
    const updated = rebuildSheetHeaders(activeSheet, nextRowOneBased - 1);
    setSheets((prev) => prev.map((s, i) => (i === selectedSheetIdx ? updated : s)));
    setMapping(autoDetectRabMapping(updated.headers));
  };

  const previewItems = useMemo(() => {
    if (!activeSheet) return [];
    const startIdx = mode === 'append' ? existingCount + 1 : 1;
    return buildRabItemsFromSheet(activeSheet, mapping, defaultCategory, startIdx);
  }, [activeSheet, mapping, defaultCategory, mode, existingCount]);

  const previewTotal = useMemo(
    () => previewItems.reduce((sum, item) => sum + item.volume * item.hargaSatuan, 0),
    [previewItems],
  );

  const handleConfirmImport = () => {
    if (previewItems.length === 0) {
      onNotify('Tidak ada baris item RAB valid untuk diimpor. Periksa pemetaan kolom.', 'warning');
      return;
    }
    onImportItems(previewItems, mode, fileName || 'Excel RAB');
    resetState();
    onClose();
  };

  const renderColumnSelect = (
    label: string,
    key: keyof RabColumnMapping,
    allowEmpty: boolean,
    emptyLabel = '-- Lewati --',
  ) => (
    <div>
      <label className="block text-[11px] font-medium text-slate-300 mb-1">{label}</label>
      <select
        value={mapping[key]}
        onChange={(e) => setMapping((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
        className="w-full h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
      >
        {allowEmpty && <option value={-1}>{emptyLabel}</option>}
        {activeSheet?.headers.map((h, i) => (
          <option key={`${key}-${i}`} value={i}>
            {h}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Impor Item RAB dari Excel"
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        {/* Info strip */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#071324] border border-[#1B314E] text-xs">
          <div className="flex items-start sm:items-center gap-2 text-slate-300">
            <FileSpreadsheet className="w-4 h-4 text-sky-400 shrink-0 mt-0.5 sm:mt-0" />
            <span>
              Item diimpor <strong className="text-white">langsung ke tabel RAB proyek aktif</strong> (bukan ke Database Harga Kontrak).
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              downloadRabExcelTemplate();
              onNotify('Template Excel RAB berhasil diunduh.', 'info');
            }}
            className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-emerald-400 hover:text-emerald-300 shrink-0 self-start sm:self-auto cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Unduh Template
          </button>
        </div>

        {/* Upload box */}
        <div className="rounded-xl border border-dashed border-[#2A4970] bg-[#081322] p-5 text-center space-y-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFileChange}
            className="hidden"
          />
          <div className="mx-auto w-10 h-10 rounded-full bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
            <Upload className="w-5 h-5 text-amber-400" />
          </div>
          <div className="text-sm font-semibold text-white">
            {fileName ? fileName : 'Pilih File Excel RAB (.xlsx, .xls, .csv)'}
          </div>
          <p className="text-[11.5px] text-slate-400">
            Mendukung kolom Kode, Uraian Pekerjaan, Kategori, Volume, Satuan, Harga Satuan, dan Catatan.
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer disabled:opacity-60"
            >
              <Upload className="w-3.5 h-3.5" />
              {loading ? 'Membaca file...' : fileName ? 'Ganti File' : 'Pilih File Excel'}
            </button>
            {fileName && (
              <button
                type="button"
                onClick={resetState}
                className="h-9 px-3 rounded-lg border border-[#1E3552] text-xs text-slate-300 hover:text-white hover:bg-[#102038] cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Mapping & Preview */}
        {activeSheet && (
          <>
            <div className="rounded-xl border border-[#1B314E] bg-[#071324] p-4 space-y-3.5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="text-xs font-semibold text-white">Pemetaan Kolom Excel</div>
                <div className="flex flex-wrap items-center gap-3">
                  {sheets.length > 1 && (
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] text-slate-400">Sheet:</label>
                      <select
                        value={selectedSheetIdx}
                        onChange={(e) => handleSelectSheet(Number(e.target.value))}
                        className="h-8 px-2 rounded-md bg-[#081322] border border-[#1E3552] text-xs text-white"
                      >
                        {sheets.map((s, idx) => (
                          <option key={s.name} value={idx}>
                            {s.name} ({Math.max(0, s.rows.length - 1)} baris)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <label className="text-[11px] text-slate-400">Baris Header:</label>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, activeSheet.rows.length)}
                      value={activeSheet.headerRowIndex + 1}
                      onChange={(e) => handleHeaderRowChange(Number(e.target.value) || 1)}
                      className="w-16 h-8 px-2 rounded-md bg-[#081322] border border-[#1E3552] text-xs font-mono text-white text-center"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {renderColumnSelect('Uraian Pekerjaan *', 'uraian', false)}
                {renderColumnSelect('Volume', 'volume', true, '-- Default 1 --')}
                {renderColumnSelect('Satuan', 'satuan', true, '-- Deteksi Otomatis --')}
                {renderColumnSelect('Harga Satuan', 'hargaSatuan', true, '-- Default Rp 0 --')}
                {renderColumnSelect('Kode Item', 'kode', true, '-- Otomatis (ITM-xxx) --')}
                {renderColumnSelect('Kategori', 'kategori', true, '-- Pakai Default --')}
                {renderColumnSelect('Catatan', 'catatan', true, '-- Lewati --')}
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">
                    Kategori Default
                  </label>
                  <select
                    value={defaultCategory}
                    onChange={(e) => setDefaultCategory(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
                  >
                    <option value="AUTO">Otomatis dari uraian</option>
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Mode impor */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMode('append')}
                className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                  mode === 'append'
                    ? 'bg-emerald-500/10 border-emerald-500/50'
                    : 'bg-[#081322] border-[#1B314E] hover:border-[#2A4970]'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <CheckCircle2
                    className={`w-4 h-4 ${mode === 'append' ? 'text-emerald-400' : 'text-slate-500'}`}
                  />
                  Tambahkan ke RAB ({existingCount} item saat ini)
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Item hasil impor ditambahkan di bawah item RAB yang sudah ada.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMode('replace')}
                className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                  mode === 'replace'
                    ? 'bg-amber-500/10 border-amber-500/50'
                    : 'bg-[#081322] border-[#1B314E] hover:border-[#2A4970]'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <AlertTriangle
                    className={`w-4 h-4 ${mode === 'replace' ? 'text-amber-400' : 'text-slate-500'}`}
                  />
                  Ganti seluruh item RAB
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Menghapus {existingCount} item RAB lama lalu menggantinya dengan isi Excel ini.
                </p>
              </button>
            </div>

            {/* Preview table */}
            <div className="rounded-xl border border-[#1B314E] overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#081424] border-b border-[#1B2F4A] text-xs">
                <span className="text-slate-300">
                  Pratinjau:{' '}
                  <span className="font-mono font-bold text-white">{previewItems.length}</span> item valid
                  {previewItems.length > 50 && (
                    <span className="text-slate-400"> (menampilkan 50 teratas)</span>
                  )}
                </span>
                <span className="text-slate-300">
                  Estimasi Total:{' '}
                  <span className="font-mono font-bold text-amber-400 tabular-nums">
                    {formatRupiah(previewTotal)}
                  </span>
                </span>
              </div>

              <div className="max-h-60 overflow-auto">
                <table className="w-full text-left border-collapse min-w-[680px] text-[12px]">
                  <thead className="sticky top-0 bg-[#081424] border-b border-[#1B2F4A] text-[11px] text-slate-400">
                    <tr>
                      <th className="py-2 px-3 w-24">Kode</th>
                      <th className="py-2 px-3">Uraian Pekerjaan</th>
                      <th className="py-2 px-3">Kategori</th>
                      <th className="py-2 px-3 text-right">Volume</th>
                      <th className="py-2 px-3">Satuan</th>
                      <th className="py-2 px-3 text-right">Harga Satuan</th>
                      <th className="py-2 px-3 text-right">Jumlah</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#152842]">
                    {previewItems.slice(0, 50).map((it) => (
                      <tr key={it.id} className="hover:bg-[#102038]">
                        <td className="py-2 px-3 font-mono text-amber-400 whitespace-nowrap">{it.kode}</td>
                        <td className="py-2 px-3 text-white">{it.uraian}</td>
                        <td className="py-2 px-3 text-slate-300">{it.kategori}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-200">
                          {formatNumberID(it.volume, 2)}
                        </td>
                        <td className="py-2 px-3 text-slate-400">{it.satuan}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-200">
                          {formatRupiah(it.hargaSatuan)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-400">
                          {formatRupiah(it.volume * it.hargaSatuan)}
                        </td>
                      </tr>
                    ))}
                    {previewItems.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-400">
                          Tidak ada item valid ditemukan. Coba ubah baris header atau pemetaan kolom di atas.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* Footer actions */}
        <div className="flex justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-[#13253E] cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={previewItems.length === 0}
            onClick={handleConfirmImport}
            className="px-5 py-2 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Impor {previewItems.length > 0 ? `${previewItems.length} Item ` : ''}ke RAB
          </button>
        </div>
      </div>
    </Modal>
  );
}
