export function formatRupiah(amount: number): string {
  const isNegative = amount < 0;
  const rounded = Math.round(Math.abs(amount));
  const formatted = rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${isNegative ? '-' : ''}Rp ${formatted}`;
}

export function formatNumberID(value: number, decimals = 0): string {
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatPercentID(value: number, decimals = 1): string {
  return `${formatNumberID(value, decimals)}%`;
}

export function formatDateID(dateStr: string): string {
  if (!dateStr) return '-';
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return dateStr;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function getWibClock(now: Date): { dateText: string; timeText: string } {
  const dateText = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(now);

  const timeParts = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).format(now);

  return {
    dateText,
    timeText: `${timeParts} WIB`,
  };
}

export function exportToCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function buildUserProfileFromEmail(rawEmail: string): {
  nama: string;
  inisial: string;
  email: string;
} {
  const email = rawEmail.trim();
  const localPart = (email.split('@')[0] ?? '').trim();

  if (!localPart) {
    return {
      nama: 'Pengguna',
      inisial: 'PG',
      email: '',
    };
  }

  // Split by common email separators and strip trailing/standalone numbers cleanly
  const rawTokens = localPart.split(/[._\-+]+/).filter(Boolean);
  const cleanedTokens = rawTokens
    .map((token) => token.replace(/\d+$/g, '').trim())
    .filter((token) => token.length > 0);

  const tokens = cleanedTokens.length > 0 ? cleanedTokens : rawTokens;

  const formattedName = tokens
    .map((t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase())
    .join(' ');

  let initials = 'US';
  if (tokens.length >= 2) {
    initials = `${tokens[0].charAt(0)}${tokens[1].charAt(0)}`.toUpperCase();
  } else if (tokens.length === 1) {
    initials = tokens[0].slice(0, 2).toUpperCase();
  }

  return {
    nama: formattedName,
    inisial: initials,
    email: email.toLowerCase(),
  };
}

