import { FormEvent, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Info,
  Lock,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import {
  formatSupabaseAuthError,
  isSupabaseConfigured,
  supabase,
} from '../lib/supabase';
import { BrandLogo } from './BrandLogo';

interface LoginPageProps {
  onLogin: (email: string, fullName?: string) => void;
}

export function LoginPage({ onLogin }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();

    if (isSupabaseConfigured && supabase) {
      if (!trimmedEmail || !password) {
        setErrorMessage('Masukkan alamat email dan kata sandi Anda.');
        return;
      }

      setSubmitting(true);
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });

        if (error) {
          setErrorMessage(formatSupabaseAuthError(error.message));
          return;
        }

        if (!data.user?.email) {
          setErrorMessage('Sesi pengguna tidak valid. Silakan coba masuk kembali.');
          return;
        }

        const metaName =
          typeof data.user.user_metadata?.full_name === 'string'
            ? data.user.user_metadata.full_name.trim()
            : undefined;

        onLogin(data.user.email, metaName || undefined);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal menghubungi server autentikasi.';
        setErrorMessage(formatSupabaseAuthError(msg));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Mode pratinjau lokal hanya ketika env Supabase belum dikonfigurasi
    setSubmitting(true);
    window.setTimeout(() => {
      onLogin(trimmedEmail);
      setSubmitting(false);
    }, 180);
  };

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-2 bg-[#040B14] text-slate-100">
      {/* Sisi Kiri: Branding & Informasi Sistem */}
      <section
        className="relative flex flex-col justify-between px-8 py-10 sm:px-12 lg:px-14 lg:py-12 border-b lg:border-b-0 lg:border-r border-[#12263C] overflow-hidden"
        style={{
          background:
            'radial-gradient(circle at 12% 18%, rgba(232, 131, 26, 0.14) 0%, rgba(10, 25, 44, 0.6) 32%, #061425 72%, #051120 100%)',
        }}
      >
        {/* Top Brand Header */}
        <div className="relative z-10 flex items-center gap-3.5">
          <BrandLogo size={38} className="shrink-0" />
          <div className="leading-tight">
            <div className="font-display font-extrabold text-white tracking-wide text-lg sm:text-[19px]">
              CV KURNIA AGUNG SENTOSA
            </div>
            <div className="text-[10.5px] font-medium tracking-[0.2em] text-[#F59E0B] uppercase mt-0.5">
              Enterprise Construction Management System
            </div>
          </div>
        </div>

        {/* Middle Hero Copy & Feature Cards */}
        <div className="relative z-10 my-12 lg:my-0 max-w-[540px]">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#5A421A] bg-[#211A0E]/80 px-3.5 py-1.5 text-xs font-medium text-[#F59E0B] mb-6">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Multi-Role RBAC Enterprise Version 2.5</span>
          </div>

          <h1
            className="font-display font-extrabold text-[clamp(2rem,3.4vw,2.95rem)] leading-[1.12] tracking-tight text-white mb-5"
            style={{ textWrap: 'balance' }}
          >
            Sistem Tata Kelola Proyek &amp;{' '}
            <span className="text-[#F59E0B]">
              Anggaran Konstruksi Terintegrasi
            </span>
          </h1>

          <p className="text-[14.5px] leading-relaxed text-slate-300/90 max-w-[490px] mb-8">
            Platform operasional terpadu untuk pengawasan RAB, Backup Volume, Kurva S,
            Logistik Material, Upah Tenaga Kerja, hingga Arus Kas Perusahaan sesuai
            otorisasi masing-masing departemen.
          </p>

          {/* 3 Feature Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="rounded-xl border border-[#1E3B5A] bg-[#0B1E33]/85 px-4 py-3.5 hover:border-[#2C547D] transition-colors">
              <div className="text-[13px] font-semibold text-[#F59E0B]">
                RAB &amp; AHSP
              </div>
              <div className="text-[11.5px] text-slate-400 mt-1">
                Analisa harga &amp; volume
              </div>
            </div>

            <div className="rounded-xl border border-[#1E3B5A] bg-[#0B1E33]/85 px-4 py-3.5 hover:border-[#2C547D] transition-colors">
              <div className="text-[13px] font-semibold text-emerald-400">
                Jadwal &amp; Kurva S
              </div>
              <div className="text-[11.5px] text-slate-400 mt-1">
                Master &amp; Look Ahead
              </div>
            </div>

            <div className="rounded-xl border border-[#1E3B5A] bg-[#0B1E33]/85 px-4 py-3.5 hover:border-[#2C547D] transition-colors">
              <div className="text-[13px] font-semibold text-sky-400">
                Keuangan Proyek
              </div>
              <div className="text-[11.5px] text-slate-400 mt-1">
                Cashflow &amp; Invoice Termin
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Copyright & Supabase Auth Indicator */}
        <div className="relative z-10 pt-5 border-t border-[#152B44] flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-slate-400">© 2026 CV Kurnia Agung Sentosa</span>
          <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
            <ShieldCheck className="w-4 h-4" />
            Supabase Authentication
          </span>
        </div>
      </section>

      {/* Sisi Kanan: Form Login */}
      <section className="flex items-center justify-center px-6 py-12 sm:px-12 bg-[#030A14]">
        <div className="w-full max-w-[400px] kas-fade-in">
          <h2 className="font-display font-bold text-[26px] tracking-tight text-white">
            Masuk ke Portal Sistem
          </h2>
          <p className="text-[13px] leading-relaxed text-slate-400 mt-1.5 mb-7">
            Masukkan email dan kata sandi resmi Anda untuk mengakses dashboard sesuai
            otorisasi peran Anda.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] leading-snug text-rose-200"
              >
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {!isSupabaseConfigured && (
              <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-[11.5px] leading-snug text-amber-200/95">
                <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Variabel <span className="font-mono text-amber-300">VITE_SUPABASE_URL</span> dan{' '}
                  <span className="font-mono text-amber-300">VITE_SUPABASE_ANON_KEY</span> belum
                  diisi. Saat ini berjalan dalam mode pratinjau lokal.
                </span>
              </div>
            )}

            {/* Alamat Email */}
            <div>
              <label
                htmlFor="login-email"
                className="block text-[12px] font-medium text-slate-200 mb-1.5"
              >
                Alamat Email
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
                  type="email"
                  required={isSupabaseConfigured}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="Masukkan email terdaftar..."
                  autoComplete="email"
                  className="w-full h-11 pl-10 pr-4 rounded-lg bg-[#0A1829] border border-[#E8831A]/80 text-[13.5px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#F59E0B] focus:ring-2 focus:ring-[#F59E0B]/20 transition-colors"
                />
              </div>
            </div>

            {/* Kata Sandi */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="login-password"
                  className="text-[12px] font-medium text-slate-200"
                >
                  Kata Sandi
                </label>
                <span className="text-[11px] text-slate-500">
                  Sensitif huruf besar/kecil
                </span>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required={isSupabaseConfigured}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="Masukkan kata sandi akun..."
                  autoComplete="current-password"
                  className="w-full h-11 pl-10 pr-11 rounded-lg bg-[#0A1829] border border-[#1E3550] text-[13.5px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#F59E0B] focus:ring-2 focus:ring-[#F59E0B]/20 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 transition-colors"
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Submit Button */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-lg kas-gold-btn text-[13.5px] font-semibold text-[#110C04] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-75 shadow-lg shadow-amber-900/25"
              >
                <span>
                  {submitting
                    ? isSupabaseConfigured
                      ? 'Memverifikasi Akun...'
                      : 'Membuka Dashboard...'
                    : 'Masuk ke Dashboard'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>

          {/* Footer Auth Note */}
          <div className="mt-6 pt-5 border-t border-[#14253B] flex items-center justify-center gap-2 text-[11.5px] text-slate-400 text-center">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Sesi terotentikasi &amp; terlindungi hak akses peranan internal (RBAC)</span>
          </div>
        </div>
      </section>
    </div>
  );
}
