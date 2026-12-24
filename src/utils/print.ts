export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface PrintReportOptions {
  title: string;
  orientation?: 'portrait' | 'landscape';
  marginMm?: number;
  bodyHtml: string;
  extraCss?: string;
  onFallback?: () => void;
}

const PRINT_IFRAME_ID = 'kas-print-report-frame';

const BASE_PRINT_CSS = `
  *, *::before, *::after {
    box-sizing: border-box;
  }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #111827;
    font-family: "Plus Jakarta Sans", "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif;
    font-size: 11px;
    line-height: 1.4;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .mono {
    font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-variant-numeric: tabular-nums;
  }
  .print-doc {
    width: 100%;
  }
  .doc-header {
    border-bottom: 2px solid #111827;
    padding-bottom: 8px;
    margin-bottom: 12px;
  }
  .doc-brand {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #B45309;
    margin-bottom: 2px;
  }
  .doc-title {
    margin: 0;
    font-size: 15px;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
    text-align: center;
    text-decoration: underline;
    text-underline-offset: 4px;
    color: #0F172A;
  }
  .doc-title-plain {
    text-decoration: none;
  }
  .doc-subtitle {
    margin: 4px 0 0;
    font-size: 10.5px;
    color: #334155;
    text-align: center;
  }
  .meta-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px 28px;
    margin-top: 10px;
    font-size: 10px;
  }
  .meta-row {
    display: grid;
    grid-template-columns: 112px 10px 1fr;
    gap: 2px;
    align-items: start;
    padding: 1px 0;
  }
  .meta-label {
    color: #334155;
    font-weight: 500;
  }
  .meta-val {
    color: #0F172A;
    font-weight: 600;
    word-break: break-word;
  }
  .data-table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 6px;
    font-size: 8.5px;
  }
  .data-table.rab-table {
    font-size: 9.5px;
  }
  .data-table thead {
    display: table-header-group;
  }
  .data-table th,
  .data-table td {
    border: 0.75px solid #1E293B;
    padding: 3px 4px;
    vertical-align: middle;
  }
  .data-table thead th {
    background-color: #DBEAFE;
    color: #0F172A;
    font-weight: 700;
    text-align: center;
    line-height: 1.25;
  }
  .data-table tbody tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .data-table tr.group-row td {
    background-color: #E2E8F0;
    font-weight: 700;
    color: #0F172A;
  }
  .data-table tr.total-row td {
    background-color: #F1F5F9;
    font-weight: 800;
    border-top: 1.5px solid #0F172A;
    color: #0F172A;
  }
  .data-table th.col-this-week,
  .data-table td.col-this-week {
    background-color: #FEF3C7;
  }
  .data-table tr.total-row td.col-this-week,
  .data-table tr.group-row td.col-this-week {
    background-color: #FDE68A;
  }
  .text-left { text-align: left !important; }
  .text-center { text-align: center !important; }
  .text-right { text-align: right !important; }
  .uppercase { text-transform: uppercase; }
  .wrap-text {
    white-space: pre-wrap;
    word-break: break-word;
  }
  .summary-wrap {
    margin-top: 14px;
    padding-top: 10px;
    border-top: 1.25px solid #0F172A;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .summary-box {
    max-width: 420px;
    font-size: 10.5px;
  }
  .summary-row {
    display: grid;
    grid-template-columns: 1fr 12px 76px 16px;
    gap: 4px;
    padding: 2.5px 0;
    align-items: center;
  }
  .summary-row.dev-row {
    border-top: 1px solid #1E293B;
    margin-top: 2px;
    padding-top: 4px;
    font-weight: 700;
  }
  .dev-pos { color: #047857; }
  .dev-neg { color: #B91C1C; }
  .signatures {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 40px;
    margin-top: 26px;
    text-align: center;
    font-size: 10.5px;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .sig-space {
    height: 52px;
  }
  .sig-name {
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 4px;
    color: #0F172A;
  }
  .sig-role {
    color: #334155;
    font-size: 9.5px;
    margin-bottom: 2px;
  }
  .page-break {
    break-before: page;
    page-break-before: always;
  }
  .photo-section-title {
    margin: 0 0 10px;
    padding-bottom: 5px;
    border-bottom: 1.5px solid #0F172A;
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: #0F172A;
  }
  .photo-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .photo-card {
    border: 0.75px solid #1E293B;
    background: #FFFFFF;
    break-inside: avoid;
    page-break-inside: avoid;
    overflow: hidden;
  }
  .photo-frame {
    width: 100%;
    aspect-ratio: 4 / 3;
    background: #F8FAFC;
    overflow: hidden;
    border-bottom: 0.75px solid #CBD5E1;
  }
  .photo-frame img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .photo-meta {
    padding: 7px 9px;
  }
  .photo-kicker {
    font-size: 8.5px;
    color: #475569;
    margin-bottom: 2px;
  }
  .photo-title {
    font-size: 10.5px;
    font-weight: 700;
    color: #0F172A;
    margin: 0 0 2px;
  }
  .photo-desc {
    font-size: 9.5px;
    color: #1E293B;
    margin: 0 0 3px;
    white-space: pre-wrap;
  }
  .photo-foot {
    font-size: 8.5px;
    color: #475569;
  }
  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
    margin: 14px 0;
  }
  .kpi-box {
    border: 0.75px solid #CBD5E1;
    background: #F8FAFC;
    padding: 10px 12px;
    border-radius: 4px;
    break-inside: avoid;
  }
  .kpi-label {
    font-size: 9.5px;
    color: #475569;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    font-weight: 600;
  }
  .kpi-value {
    font-size: 14px;
    font-weight: 800;
    color: #0F172A;
    margin-top: 3px;
  }
  .kpi-sub {
    font-size: 9.5px;
    color: #334155;
    margin-top: 1px;
  }
  .report-box {
    border: 0.75px solid #CBD5E1;
    padding: 12px 14px;
    border-radius: 4px;
    background: #FFFFFF;
    margin-top: 12px;
    break-inside: avoid;
  }
  .report-box-title {
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: #0F172A;
    margin: 0 0 6px;
    border-bottom: 0.75px solid #E2E8F0;
    padding-bottom: 4px;
  }
  .report-box-body {
    font-size: 11px;
    line-height: 1.55;
    color: #1E293B;
    white-space: pre-wrap;
    word-break: break-word;
    margin: 0;
  }
  .print-footer {
    margin-top: 18px;
    padding-top: 6px;
    border-top: 0.5px solid #CBD5E1;
    font-size: 8.5px;
    color: #64748B;
    display: flex;
    justify-content: space-between;
  }
`;

function waitForImages(doc: Document, timeoutMs = 1500): Promise<void> {
  const images = Array.from(doc.querySelectorAll('img'));
  if (images.length === 0) return Promise.resolve();

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    const timer = window.setTimeout(finish, timeoutMs);
    let remaining = images.length;

    const markDone = () => {
      remaining -= 1;
      if (remaining <= 0) {
        window.clearTimeout(timer);
        finish();
      }
    };

    for (const img of images) {
      if (img.complete) {
        markDone();
      } else {
        img.addEventListener('load', markDone, { once: true });
        img.addEventListener('error', markDone, { once: true });
      }
    }
  });
}

function removeExistingPrintFrame() {
  const existing = document.getElementById(PRINT_IFRAME_ID);
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
  }
}

export function buildPrintableHtmlDocument({
  title,
  orientation = 'portrait',
  marginMm = 10,
  bodyHtml,
  extraCss = '',
}: Omit<PrintReportOptions, 'onFallback'>): string {
  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page {
      size: A4 ${orientation};
      margin: ${marginMm}mm;
    }
    @media screen {
      html, body {
        background: #E2E8F0;
        padding: 16px;
      }
      .print-doc {
        background: #FFFFFF;
        width: ${orientation === 'landscape' ? '297mm' : '210mm'};
        max-width: 100%;
        min-height: ${orientation === 'landscape' ? '190mm' : '270mm'};
        margin: 0 auto;
        padding: ${marginMm}mm;
        box-shadow: 0 12px 32px -12px rgba(15, 23, 42, 0.35);
        border-radius: 3px;
      }
    }
    ${BASE_PRINT_CSS}
    ${extraCss}
  </style>
</head>
<body>
  <div class="print-doc">${bodyHtml}</div>
</body>
</html>`;
}

export function printHtmlReport({
  title,
  orientation = 'portrait',
  marginMm = 10,
  bodyHtml,
  extraCss = '',
  onFallback,
}: PrintReportOptions): void {
  try {
    removeExistingPrintFrame();

    const iframe = document.createElement('iframe');
    iframe.id = PRINT_IFRAME_ID;
    iframe.title = title;
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '1px';
    iframe.style.height = '1px';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';

    const html = buildPrintableHtmlDocument({
      title,
      orientation,
      marginMm,
      bodyHtml,
      extraCss,
    });

    document.body.appendChild(iframe);

    const triggerPrint = () => {
      const win = iframe.contentWindow;
      const doc = iframe.contentDocument;
      if (!win || !doc) {
        removeExistingPrintFrame();
        onFallback?.();
        window.print();
        return;
      }

      const cleanup = () => {
        window.setTimeout(() => {
          removeExistingPrintFrame();
        }, 500);
      };

      win.addEventListener('afterprint', cleanup, { once: true });
      window.setTimeout(removeExistingPrintFrame, 60_000);

      try {
        win.focus();
        win.print();
      } catch {
        removeExistingPrintFrame();
        onFallback?.();
        window.print();
      }
    };

    iframe.addEventListener('load', () => {
      const doc = iframe.contentDocument;
      if (doc && doc.querySelectorAll('img').length > 0) {
        void waitForImages(doc).then(triggerPrint);
      } else {
        triggerPrint();
      }
    }, { once: true });

    iframe.srcdoc = html;
  } catch {
    removeExistingPrintFrame();
    onFallback?.();
    window.print();
  }
}
