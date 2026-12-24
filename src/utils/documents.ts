export const DOCUMENT_STORAGE_BUCKET = 'project-documents';
export const MAX_STORAGE_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_INLINE_BYTES = 2 * 1024 * 1024; // 2 MB fallback when bucket unavailable

export const ALLOWED_DOC_EXTENSIONS = [
  'pdf',
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'xls',
  'xlsx',
  'csv',
  'doc',
  'docx',
  'ppt',
  'pptx',
  'txt',
  'zip',
  'rar',
  'dwg',
  'dxf',
] as const;

export const ACCEPT_DOC_ATTR = ALLOWED_DOC_EXTENSIONS.map((ext) => `.${ext}`).join(',');

export function formatFileSizeID(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toLocaleString('id-ID', { minimumFractionDigits: kb < 10 ? 1 : 0, maximumFractionDigits: 1 })} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

export function sanitizeStorageFileName(rawName: string): string {
  const cleaned = rawName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return 'dokumen';
  return cleaned.slice(0, 120);
}

export function getFileExtension(fileName?: string | null): string {
  if (!fileName) return '';
  const clean = fileName.split('?')[0].split('#')[0];
  const idx = clean.lastIndexOf('.');
  if (idx === -1 || idx === clean.length - 1) return '';
  return clean.slice(idx + 1).toLowerCase();
}

export function stripFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx > 0 ? fileName.slice(0, idx) : fileName;
}

export function guessMimeFromName(fileName?: string | null): string {
  const ext = getFileExtension(fileName);
  switch (ext) {
    case 'pdf':
      return 'application/pdf';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'xls':
      return 'application/vnd.ms-excel';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'csv':
      return 'text/csv';
    case 'doc':
      return 'application/msword';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'ppt':
      return 'application/vnd.ms-powerpoint';
    case 'pptx':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    case 'txt':
      return 'text/plain';
    case 'zip':
      return 'application/zip';
    case 'rar':
      return 'application/x-rar-compressed';
    case 'dwg':
    case 'dxf':
      return 'application/acad';
    default:
      return 'application/octet-stream';
  }
}

export type DocFileKind = 'pdf' | 'image' | 'sheet' | 'word' | 'text' | 'archive' | 'cad' | 'other';

export function getDocFileKind(fileName?: string | null, mimeType?: string | null): DocFileKind {
  const mime = (mimeType || '').toLowerCase();
  const ext = getFileExtension(fileName);

  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (
    mime.startsWith('image/jpeg') ||
    mime.startsWith('image/png') ||
    mime.startsWith('image/webp') ||
    mime.startsWith('image/gif') ||
    ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)
  ) {
    return 'image';
  }
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv' || mime.includes('spreadsheet') || mime.includes('excel')) {
    return 'sheet';
  }
  if (ext === 'doc' || ext === 'docx' || mime.includes('word')) return 'word';
  if (ext === 'txt' || mime === 'text/plain') return 'text';
  if (ext === 'zip' || ext === 'rar' || mime.includes('zip') || mime.includes('rar')) return 'archive';
  if (ext === 'dwg' || ext === 'dxf') return 'cad';
  return 'other';
}

export function validateDocumentFile(file: File): { ok: true } | { ok: false; reason: string } {
  const ext = getFileExtension(file.name);
  if (!ext || !(ALLOWED_DOC_EXTENSIONS as readonly string[]).includes(ext)) {
    return {
      ok: false,
      reason: `Format berkas ".${ext || 'tidak dikenal'}" tidak didukung. Gunakan PDF, gambar (JPG/PNG/WEBP), Excel/CSV, Word, PPT, TXT, ZIP, atau DWG/DXF.`,
    };
  }
  if (file.size === 0) {
    return { ok: false, reason: 'Berkas kosong (0 B) tidak dapat diunggah.' };
  }
  if (file.size > MAX_STORAGE_BYTES) {
    return {
      ok: false,
      reason: `Ukuran berkas melebihi batas maksimal ${formatFileSizeID(MAX_STORAGE_BYTES)}.`,
    };
  }
  return { ok: true };
}

export interface ParsedStoredFile {
  kind: 'storage' | 'inline' | 'url' | 'none';
  storagePath?: string;
  dataUrl?: string;
  url?: string;
  fileName?: string;
  mimeType?: string;
}

export function encodeStorageFilePath(storagePath: string): string {
  return `storage:${storagePath}`;
}

export function encodeInlineFilePath(fileName: string, dataUrl: string): string {
  return `inline:${encodeURIComponent(fileName)}::${dataUrl}`;
}

export function parseStoredFilePath(raw?: string | null): ParsedStoredFile {
  if (!raw || typeof raw !== 'string') return { kind: 'none' };
  const trimmed = raw.trim();
  if (!trimmed) return { kind: 'none' };

  if (trimmed.startsWith('storage:')) {
    const storagePath = trimmed.slice('storage:'.length);
    if (!storagePath) return { kind: 'none' };
    const parts = storagePath.split('/');
    const fileName = parts[parts.length - 1] || 'dokumen';
    return {
      kind: 'storage',
      storagePath,
      fileName,
      mimeType: guessMimeFromName(fileName),
    };
  }

  if (trimmed.startsWith('inline:')) {
    const rest = trimmed.slice('inline:'.length);
    const sep = rest.indexOf('::');
    if (sep > 0) {
      let fileName = 'dokumen';
      try {
        fileName = decodeURIComponent(rest.slice(0, sep));
      } catch {
        fileName = rest.slice(0, sep);
      }
      const dataUrl = rest.slice(sep + 2);
      const mimeMatch = dataUrl.match(/^data:([^;,]+)/);
      const mimeType = mimeMatch?.[1] || guessMimeFromName(fileName);
      if (dataUrl.startsWith('data:') && !mimeType.startsWith('text/html') && mimeType !== 'image/svg+xml') {
        return { kind: 'inline', fileName, dataUrl, mimeType };
      }
    }
    return { kind: 'none' };
  }

  if (trimmed.startsWith('data:')) {
    const mimeMatch = trimmed.match(/^data:([^;,]+)/);
    const mimeType = mimeMatch?.[1] || 'application/octet-stream';
    if (mimeType.startsWith('text/html') || mimeType === 'image/svg+xml') {
      return { kind: 'none' };
    }
    return { kind: 'inline', dataUrl: trimmed, mimeType, fileName: 'dokumen' };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    const fileName = trimmed.split('/').pop()?.split('?')[0] || 'dokumen';
    return { kind: 'url', url: trimmed, fileName, mimeType: guessMimeFromName(fileName) };
  }

  // Legacy plain Supabase storage path (without storage: prefix)
  const parts = trimmed.split('/');
  const fileName = parts[parts.length - 1] || 'dokumen';
  return {
    kind: 'storage',
    storagePath: trimmed,
    fileName,
    mimeType: guessMimeFromName(fileName),
  };
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca berkas.'));
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Format hasil pembacaan berkas tidak valid.'));
      }
    };
    reader.readAsDataURL(file);
  });
}

export async function compressImageFileForArchive(file: File, maxWidth = 1400, quality = 0.78): Promise<File> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return file;
  try {
    const dataUrl = await fileToDataUrl(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal memuat gambar.'));
      el.src = dataUrl;
    });
    const scale = img.width > maxWidth ? maxWidth / img.width : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality),
    );
    if (!blob || blob.size >= file.size) return file;
    const newName = `${stripFileExtension(file.name)}.jpg`;
    return new File([blob], newName, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64 = ''] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+)/);
  const mime = mimeMatch?.[1] || 'application/octet-stream';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName || 'dokumen';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
