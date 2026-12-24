import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const rawAnonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

const isPlaceholderUrl =
  !rawUrl ||
  rawUrl.includes('your-project-ref') ||
  !/^https?:\/\/.+/i.test(rawUrl);

const isPlaceholderKey =
  !rawAnonKey ||
  rawAnonKey === 'YOUR_SUPABASE_ANON_KEY' ||
  rawAnonKey.length < 20;

export const isSupabaseConfigured = !isPlaceholderUrl && !isPlaceholderKey;

/**
 * Instance client Supabase untuk autentikasi & akses tabel dengan RLS.
 * Bernilai `null` jika `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` belum diisi di `.env`.
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null;

/**
 * Menerjemahkan pesan error autentikasi Supabase ke bahasa Indonesia yang jelas.
 */
export function formatSupabaseAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Email atau kata sandi tidak sesuai. Periksa kembali akun Anda.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Email Anda belum diverifikasi. Silakan periksa kotak masuk email Anda.';
  }
  if (lower.includes('too many requests') || lower.includes('rate limit')) {
    return 'Terlalu banyak percobaan masuk. Tunggu beberapa saat lalu coba lagi.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Gagal terhubung ke server Supabase. Periksa koneksi internet dan URL proyek.';
  }
  if (lower.includes('user not found')) {
    return 'Akun dengan email tersebut tidak ditemukan.';
  }
  if (lower.includes('already registered') || lower.includes('user already exists')) {
    return 'Email tersebut sudah terdaftar di sistem.';
  }
  if (lower.includes('signups not allowed') || lower.includes('signup is disabled')) {
    return 'Pendaftaran mandiri dinonaktifkan di Supabase. Tambahkan user melalui Supabase Dashboard → Authentication → Users.';
  }
  if (lower.includes('password should be at least')) {
    return 'Kata sandi minimal 6 karakter.';
  }
  if (lower.includes('unable to validate email')) {
    return 'Format alamat email tidak valid.';
  }
  return message || 'Terjadi kesalahan saat proses autentikasi.';
}

export interface RegisterUserResult {
  userId: string | null;
  emailConfirmed: boolean;
  error?: string;
}

/**
 * Mendaftarkan akun login baru menggunakan client Supabase sementara (tanpa menyimpan sesi)
 * sehingga sesi login admin yang sedang aktif tidak tergantikan.
 */
export async function registerUserAccount(params: {
  email: string;
  password: string;
  fullName: string;
}): Promise<RegisterUserResult> {
  if (!isSupabaseConfigured) {
    return {
      userId: null,
      emailConfirmed: false,
      error: 'Supabase belum dikonfigurasi.',
    };
  }

  const tempClient = createClient(rawUrl, rawAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const { data, error } = await tempClient.auth.signUp({
    email: params.email.trim().toLowerCase(),
    password: params.password,
    options: {
      data: {
        full_name: params.fullName.trim(),
      },
    },
  });

  if (error) {
    return {
      userId: null,
      emailConfirmed: false,
      error: formatSupabaseAuthError(error.message),
    };
  }

  if (!data.user?.id) {
    return {
      userId: null,
      emailConfirmed: false,
      error: 'Pendaftaran tidak mengembalikan ID pengguna.',
    };
  }

  // Pada Supabase, jika email sudah terdaftar dengan konfirmasi aktif, identities bisa kosong
  if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return {
      userId: null,
      emailConfirmed: false,
      error: 'Email tersebut sudah terdaftar di sistem.',
    };
  }

  return {
    userId: data.user.id,
    emailConfirmed: Boolean(data.session || data.user.email_confirmed_at),
  };
}

