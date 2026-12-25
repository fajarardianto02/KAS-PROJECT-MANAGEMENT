-- =============================================================================
-- CV KURNIA AGUNG SENTOSA — Enterprise Construction Management System
-- Skema Database PostgreSQL & Kebijakan Row Level Security (RLS) untuk Supabase
-- Jalankan seluruh skrip ini di Supabase Dashboard -> SQL Editor -> New Query
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. FUNGSI UTILITAS & TRIGGER
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. PROFIL PENGGUNA & KEANGGOTAAN PROYEK (RBAC)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'viewer'
    CHECK (role IN ('super_admin', 'project_manager', 'estimator', 'finance', 'site_engineer', 'viewer')),
  jabatan TEXT NOT NULL DEFAULT 'Staf Proyek',
  phone TEXT,
  allowed_routes TEXT[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Migrasi aman untuk database yang sudah berjalan
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS allowed_routes TEXT[];

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', split_part(NEW.email, '@', 1)),
    'viewer'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- -----------------------------------------------------------------------------
-- 3. TABEL UTAMA PROYEK & ANGGOTA PROYEK
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  klien TEXT NOT NULL DEFAULT '',
  lokasi TEXT NOT NULL DEFAULT '',
  nilai_kontrak NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (nilai_kontrak >= 0),
  biaya_aktual NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (biaya_aktual >= 0),
  progress_fisik NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (progress_fisik >= 0 AND progress_fisik <= 100),
  progress_rencana NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (progress_rencana >= 0 AND progress_rencana <= 100),
  status TEXT NOT NULL DEFAULT 'On Track'
    CHECK (status IN ('On Track', 'Warning', 'Critical')),
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  end_date DATE NOT NULL DEFAULT CURRENT_DATE,
  manajer TEXT NOT NULL DEFAULT '',
  deskripsi TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_projects_updated_at ON public.projects;
CREATE TRIGGER trg_projects_updated_at
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.project_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  member_role TEXT NOT NULL DEFAULT 'viewer'
    CHECK (member_role IN ('manager', 'editor', 'viewer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_project_members_user ON public.project_members(user_id);
CREATE INDEX IF NOT EXISTS idx_project_members_project ON public.project_members(project_id);

-- Otomatis jadikan pembuat proyek sebagai manager di project_members
CREATE OR REPLACE FUNCTION public.handle_new_project_member()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.created_by IS NOT NULL THEN
    INSERT INTO public.project_members (project_id, user_id, member_role)
    VALUES (NEW.id, NEW.created_by, 'manager')
    ON CONFLICT (project_id, user_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_project_created_add_member ON public.projects;
CREATE TRIGGER on_project_created_add_member
  AFTER INSERT ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_project_member();

-- Helper RBAC (SECURITY DEFINER dengan search_path terkunci)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role IN ('super_admin', 'project_manager')
  );
$$;

CREATE OR REPLACE FUNCTION public.has_project_access(p_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.project_members
      WHERE project_id = p_project_id
        AND user_id = auth.uid()
    );
$$;

CREATE OR REPLACE FUNCTION public.is_editor_or_above()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role <> 'viewer'
  );
$$;

CREATE OR REPLACE FUNCTION public.can_edit_project(p_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin()
    OR (
      public.is_editor_or_above()
      AND EXISTS (
        SELECT 1
        FROM public.project_members
        WHERE project_id = p_project_id
          AND user_id = auth.uid()
          AND member_role IN ('manager', 'editor')
      )
    );
$$;

-- -----------------------------------------------------------------------------
-- 4. DATABASE HARGA KONTRAK (EXCEL), AHSP, RAB, BOQ & BACKUP VOLUME
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.price_database_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor INTEGER NOT NULL DEFAULT 1,
  kode TEXT NOT NULL,
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL DEFAULT 'ls',
  harga_satuan NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (harga_satuan >= 0),
  kategori TEXT,
  sumber_file TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_price_db_kode ON public.price_database_items(kode);
DROP TRIGGER IF EXISTS trg_price_db_updated_at ON public.price_database_items;
CREATE TRIGGER trg_price_db_updated_at
  BEFORE UPDATE ON public.price_database_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.ahsp_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama_pekerjaan TEXT NOT NULL,
  kategori TEXT NOT NULL DEFAULT 'Pekerjaan Lain',
  satuan TEXT NOT NULL DEFAULT 'm3',
  overhead_pct NUMERIC(5, 2) NOT NULL DEFAULT 10 CHECK (overhead_pct >= 0 AND overhead_pct <= 100),
  komponen JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_ahsp_updated_at ON public.ahsp_items;
CREATE TRIGGER trg_ahsp_updated_at
  BEFORE UPDATE ON public.ahsp_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.rab_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  kode TEXT NOT NULL,
  uraian TEXT NOT NULL,
  kategori TEXT NOT NULL DEFAULT 'Pekerjaan Lain',
  satuan TEXT NOT NULL DEFAULT 'ls',
  volume NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (volume >= 0),
  harga_satuan NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (harga_satuan >= 0),
  jumlah_harga NUMERIC(18, 2) GENERATED ALWAYS AS (volume * harga_satuan) STORED,
  bobot_override NUMERIC(5, 2),
  catatan TEXT,
  database_ref_kode TEXT,
  ahsp_ref_id UUID REFERENCES public.ahsp_items(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rab_items_project ON public.rab_items(project_id);
CREATE INDEX IF NOT EXISTS idx_rab_items_kategori ON public.rab_items(kategori);
DROP TRIGGER IF EXISTS trg_rab_items_updated_at ON public.rab_items;
CREATE TRIGGER trg_rab_items_updated_at
  BEFORE UPDATE ON public.rab_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.boq_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  kode TEXT NOT NULL,
  uraian TEXT NOT NULL,
  kategori TEXT NOT NULL DEFAULT 'Pekerjaan Lain',
  satuan TEXT NOT NULL,
  volume_kontrak NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (volume_kontrak >= 0),
  volume_terpasang NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (volume_terpasang >= 0),
  harga_satuan NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (harga_satuan >= 0),
  spesifikasi TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_boq_items_project ON public.boq_items(project_id);
DROP TRIGGER IF EXISTS trg_boq_items_updated_at ON public.boq_items;
CREATE TRIGGER trg_boq_items_updated_at
  BEFORE UPDATE ON public.boq_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.backup_volumes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  kode TEXT NOT NULL,
  uraian TEXT NOT NULL,
  kategori TEXT NOT NULL DEFAULT 'Pekerjaan Lain',
  satuan TEXT NOT NULL,
  panjang NUMERIC(12, 3) NOT NULL DEFAULT 0,
  lebar NUMERIC(12, 3) NOT NULL DEFAULT 0,
  tinggi NUMERIC(12, 3) NOT NULL DEFAULT 0,
  jumlah_unit NUMERIC(10, 2) NOT NULL DEFAULT 1,
  pengurang NUMERIC(12, 3) NOT NULL DEFAULT 0,
  gambar_ref TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_backup_volumes_project ON public.backup_volumes(project_id);
DROP TRIGGER IF EXISTS trg_backup_volumes_updated_at ON public.backup_volumes;
CREATE TRIGGER trg_backup_volumes_updated_at
  BEFORE UPDATE ON public.backup_volumes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. JADWAL, TUGAS, PROGRESS LAPANGAN, DEADLINE & AKTIVITAS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.schedule_milestones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  kode TEXT NOT NULL,
  nama TEXT NOT NULL,
  kategori TEXT NOT NULL DEFAULT 'Pekerjaan Lain',
  start_month SMALLINT NOT NULL CHECK (start_month BETWEEN 1 AND 12),
  duration_months SMALLINT NOT NULL CHECK (duration_months >= 1 AND duration_months <= 12),
  planned_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
  actual_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
  pic TEXT NOT NULL DEFAULT '-',
  status TEXT NOT NULL DEFAULT 'Menunggu' CHECK (status IN ('Selesai', 'Berjalan', 'Menunggu')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_schedule_project ON public.schedule_milestones(project_id);

CREATE TABLE IF NOT EXISTS public.project_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  judul TEXT NOT NULL,
  kategori TEXT NOT NULL DEFAULT 'Pekerjaan Lain',
  pic TEXT NOT NULL DEFAULT '-',
  deadline DATE,
  prioritas TEXT NOT NULL DEFAULT 'Sedang' CHECK (prioritas IN ('Tinggi', 'Sedang', 'Rendah')),
  status TEXT NOT NULL DEFAULT 'Belum Mulai'
    CHECK (status IN ('Belum Mulai', 'Sedang Berjalan', 'Review', 'Selesai')),
  catatan TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tasks_project ON public.project_tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON public.project_tasks(status);

CREATE TABLE IF NOT EXISTS public.progress_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  minggu_ke INTEGER NOT NULL CHECK (minggu_ke >= 1),
  periode TEXT NOT NULL DEFAULT '',
  planned_pct NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (planned_pct >= 0 AND planned_pct <= 100),
  actual_pct NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (actual_pct >= 0 AND actual_pct <= 100),
  cuaca TEXT NOT NULL DEFAULT '',
  tenaga_kerja INTEGER NOT NULL DEFAULT 0 CHECK (tenaga_kerja >= 0),
  ringkasan TEXT NOT NULL DEFAULT '',
  pelapor TEXT NOT NULL DEFAULT '-',
  opname_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_progress_logs_project ON public.progress_logs(project_id);
DROP TRIGGER IF EXISTS trg_progress_logs_updated_at ON public.progress_logs;
CREATE TRIGGER trg_progress_logs_updated_at
  BEFORE UPDATE ON public.progress_logs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.deadlines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  judul TEXT NOT NULL,
  tanggal TEXT NOT NULL DEFAULT '',
  sisa_hari TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'On Track' CHECK (status IN ('On Track', 'Warning', 'Critical')),
  route TEXT NOT NULL DEFAULT 'tasks',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.field_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  waktu TEXT NOT NULL DEFAULT '',
  pelapor TEXT NOT NULL DEFAULT '-',
  deskripsi TEXT NOT NULL,
  lokasi TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 6. MANPOWER & ABSENSI
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.manpower (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  nip TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  jabatan TEXT NOT NULL DEFAULT '',
  divisi TEXT NOT NULL DEFAULT 'Pekerjaan Lain',
  upah_harian NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (upah_harian >= 0),
  status_kehadiran TEXT NOT NULL DEFAULT 'Belum Absen'
    CHECK (status_kehadiran IN ('Belum Absen', 'Hadir', 'Izin', 'Alpha')),
  hari_kerja_bulan_ini INTEGER NOT NULL DEFAULT 0 CHECK (hari_kerja_bulan_ini >= 0),
  lembur_jam NUMERIC(8, 2) NOT NULL DEFAULT 0 CHECK (lembur_jam >= 0),
  telepon TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_manpower_project ON public.manpower(project_id);
DROP TRIGGER IF EXISTS trg_manpower_updated_at ON public.manpower;
CREATE TRIGGER trg_manpower_updated_at
  BEFORE UPDATE ON public.manpower
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.attendance_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  manpower_id UUID NOT NULL REFERENCES public.manpower(id) ON DELETE CASCADE,
  tanggal DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Hadir', 'Izin', 'Alpha')),
  lembur_jam NUMERIC(6, 2) NOT NULL DEFAULT 0,
  catatan TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (manpower_id, tanggal)
);

-- -----------------------------------------------------------------------------
-- 7. MATERIAL, ALAT, PENGADAAN, VENDOR, KEUANGAN & DOKUMEN
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vendors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nama TEXT NOT NULL,
  bidang TEXT NOT NULL DEFAULT '',
  kontak TEXT NOT NULL DEFAULT '',
  telepon TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  kota TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Evaluasi')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  kode TEXT NOT NULL,
  nama TEXT NOT NULL,
  kategori TEXT NOT NULL DEFAULT 'Pekerjaan Lain',
  satuan TEXT NOT NULL DEFAULT 'unit',
  stok NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (stok >= 0),
  min_stok NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (min_stok >= 0),
  harga_satuan NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (harga_satuan >= 0),
  lokasi_simpan TEXT NOT NULL DEFAULT '',
  terakhir_update DATE NOT NULL DEFAULT CURRENT_DATE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_materials_project ON public.materials(project_id);

CREATE TABLE IF NOT EXISTS public.equipment (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  jenis TEXT NOT NULL DEFAULT 'Alat Ringan'
    CHECK (jenis IN ('Alat Berat', 'Alat Ringan', 'Survey', 'K3')),
  kepemilikan TEXT NOT NULL DEFAULT 'Milik Sendiri'
    CHECK (kepemilikan IN ('Milik Sendiri', 'Sewa')),
  status TEXT NOT NULL DEFAULT 'Tersedia'
    CHECK (status IN ('Tersedia', 'Digunakan', 'Perawatan')),
  lokasi TEXT NOT NULL DEFAULT '',
  operator TEXT NOT NULL DEFAULT '',
  biaya_harian NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (biaya_harian >= 0),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.procurement_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  nomor_po TEXT NOT NULL UNIQUE,
  vendor TEXT NOT NULL DEFAULT '',
  item TEXT NOT NULL,
  kategori TEXT NOT NULL DEFAULT 'Struktur',
  jumlah TEXT NOT NULL DEFAULT '',
  nilai NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (nilai >= 0),
  tanggal_order DATE NOT NULL DEFAULT CURRENT_DATE,
  estimasi_tiba DATE,
  status TEXT NOT NULL DEFAULT 'Draft'
    CHECK (status IN ('Draft', 'Menunggu Persetujuan', 'Disetujui', 'Diterima')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_procurement_project ON public.procurement_orders(project_id);

CREATE TABLE IF NOT EXISTS public.finance_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  tanggal DATE NOT NULL DEFAULT CURRENT_DATE,
  referensi TEXT NOT NULL DEFAULT '',
  deskripsi TEXT NOT NULL,
  kategori TEXT NOT NULL DEFAULT 'Operasional',
  tipe TEXT NOT NULL CHECK (tipe IN ('Masuk', 'Keluar')),
  nominal NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (nominal >= 0),
  status TEXT NOT NULL DEFAULT 'Menunggu' CHECK (status IN ('Terverifikasi', 'Menunggu')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_finance_project ON public.finance_entries(project_id);
CREATE INDEX IF NOT EXISTS idx_finance_tanggal ON public.finance_entries(tanggal DESC);

CREATE TABLE IF NOT EXISTS public.documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  kode TEXT NOT NULL,
  nama TEXT NOT NULL,
  kategori TEXT NOT NULL DEFAULT 'Laporan Harian'
    CHECK (kategori IN ('Kontrak', 'Gambar Kerja', 'RAB & Teknis', 'Laporan Harian', 'K3 & Legal')),
  versi TEXT NOT NULL DEFAULT 'v1.0',
  ukuran TEXT NOT NULL DEFAULT '',
  tanggal DATE NOT NULL DEFAULT CURRENT_DATE,
  pengunggah TEXT NOT NULL DEFAULT '-',
  file_path TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_documents_project ON public.documents(project_id);

-- -----------------------------------------------------------------------------
-- 7.5 MIGRASI OTOMATIS (AMAN JIKA TABEL VERSI LAMA SUDAH ADA)
-- Menambahkan kolom created_by & kolom baru yang belum ada pada tabel lama
-- serta melonggarkan constraint lama agar skrip dapat dijalankan ulang tanpa error.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'projects',
    'price_database_items',
    'ahsp_items',
    'rab_items',
    'boq_items',
    'backup_volumes',
    'schedule_milestones',
    'project_tasks',
    'progress_logs',
    'deadlines',
    'field_activities',
    'manpower',
    'attendance_logs',
    'vendors',
    'materials',
    'equipment',
    'procurement_orders',
    'finance_entries',
    'documents'
  ]
  LOOP
    EXECUTE format(
      'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;',
      tbl
    );
  END LOOP;
END;
$$;

-- Izinkan project_id bernilai NULL pada tabel operasional
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'rab_items',
    'boq_items',
    'backup_volumes',
    'schedule_milestones',
    'project_tasks',
    'progress_logs',
    'attendance_logs',
    'materials',
    'procurement_orders',
    'finance_entries',
    'documents'
  ]
  LOOP
    EXECUTE format(
      'ALTER TABLE public.%I ALTER COLUMN project_id DROP NOT NULL;',
      tbl
    );
  END LOOP;
END;
$$;

-- Tambah kolom baru versi terbaru jika belum ada di tabel lama
ALTER TABLE public.schedule_milestones ADD COLUMN IF NOT EXISTS pic TEXT NOT NULL DEFAULT '-';
ALTER TABLE public.schedule_milestones ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'Menunggu';

ALTER TABLE public.project_tasks ADD COLUMN IF NOT EXISTS deadline DATE;
ALTER TABLE public.project_tasks ADD COLUMN IF NOT EXISTS catatan TEXT NOT NULL DEFAULT '';

ALTER TABLE public.progress_logs ADD COLUMN IF NOT EXISTS periode TEXT NOT NULL DEFAULT '';
ALTER TABLE public.progress_logs ADD COLUMN IF NOT EXISTS ringkasan TEXT NOT NULL DEFAULT '';
ALTER TABLE public.progress_logs ADD COLUMN IF NOT EXISTS pelapor TEXT NOT NULL DEFAULT '-';
ALTER TABLE public.progress_logs ADD COLUMN IF NOT EXISTS opname_data JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.manpower ADD COLUMN IF NOT EXISTS nip TEXT;
ALTER TABLE public.manpower ADD COLUMN IF NOT EXISTS jabatan TEXT NOT NULL DEFAULT '';
ALTER TABLE public.manpower ADD COLUMN IF NOT EXISTS divisi TEXT NOT NULL DEFAULT 'Pekerjaan Lain';
ALTER TABLE public.manpower ADD COLUMN IF NOT EXISTS hari_kerja_bulan_ini INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS bidang TEXT NOT NULL DEFAULT '';
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';

ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS min_stok NUMERIC(14, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS lokasi_simpan TEXT NOT NULL DEFAULT '';
ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS terakhir_update DATE NOT NULL DEFAULT CURRENT_DATE;

ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS lokasi TEXT NOT NULL DEFAULT '';
ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS biaya_harian NUMERIC(14, 2) NOT NULL DEFAULT 0;

ALTER TABLE public.procurement_orders ADD COLUMN IF NOT EXISTS vendor TEXT NOT NULL DEFAULT '';
ALTER TABLE public.procurement_orders ADD COLUMN IF NOT EXISTS item TEXT NOT NULL DEFAULT '';
ALTER TABLE public.procurement_orders ADD COLUMN IF NOT EXISTS kategori TEXT NOT NULL DEFAULT 'Struktur';
ALTER TABLE public.procurement_orders ADD COLUMN IF NOT EXISTS jumlah TEXT NOT NULL DEFAULT '';
ALTER TABLE public.procurement_orders ADD COLUMN IF NOT EXISTS nilai NUMERIC(18, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.procurement_orders ADD COLUMN IF NOT EXISTS tanggal_order DATE NOT NULL DEFAULT CURRENT_DATE;
ALTER TABLE public.procurement_orders ADD COLUMN IF NOT EXISTS estimasi_tiba DATE;

ALTER TABLE public.finance_entries ADD COLUMN IF NOT EXISTS deskripsi TEXT NOT NULL DEFAULT '';
ALTER TABLE public.finance_entries ADD COLUMN IF NOT EXISTS tipe TEXT NOT NULL DEFAULT 'Keluar';

ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS kode TEXT NOT NULL DEFAULT '';
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS nama TEXT NOT NULL DEFAULT '';
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS pengunggah TEXT NOT NULL DEFAULT '-';

-- Longgarkan NOT NULL pada kolom lama yang diganti namanya (jika ada)
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (table_name, column_name) IN (
        ('project_tasks', 'due_date'),
        ('progress_logs', 'tanggal'),
        ('progress_logs', 'catatan'),
        ('manpower', 'kode'),
        ('manpower', 'peran'),
        ('manpower', 'tim'),
        ('vendors', 'kategori'),
        ('materials', 'stok_minimum'),
        ('materials', 'lokasi_gudang'),
        ('equipment', 'jam_pakai'),
        ('equipment', 'biaya_per_jam'),
        ('procurement_orders', 'item_ringkas'),
        ('procurement_orders', 'tanggal'),
        ('procurement_orders', 'nilai_po'),
        ('finance_entries', 'jenis'),
        ('finance_entries', 'uraian'),
        ('documents', 'nomor'),
        ('documents', 'judul'),
        ('documents', 'diunggah_oleh'),
        ('documents', 'status')
      )
  LOOP
    EXECUTE format(
      'ALTER TABLE public.%I ALTER COLUMN %I DROP NOT NULL;',
      rec.table_name, rec.column_name
    );
  END LOOP;
END;
$$;

-- Hapus CHECK constraint lama yang bertabrakan dengan nilai status versi baru (jika ada)
ALTER TABLE public.project_tasks DROP CONSTRAINT IF EXISTS project_tasks_status_check;
ALTER TABLE public.vendors DROP CONSTRAINT IF EXISTS vendors_status_check;
ALTER TABLE public.equipment DROP CONSTRAINT IF EXISTS equipment_status_check;
ALTER TABLE public.procurement_orders DROP CONSTRAINT IF EXISTS procurement_orders_status_check;
ALTER TABLE public.documents DROP CONSTRAINT IF EXISTS documents_status_check;

-- Izinkan kategori & divisi kustom (hapus CHECK constraint enum lama jika ada)
ALTER TABLE public.price_database_items DROP CONSTRAINT IF EXISTS price_database_items_kategori_check;
ALTER TABLE public.ahsp_items DROP CONSTRAINT IF EXISTS ahsp_items_kategori_check;
ALTER TABLE public.rab_items DROP CONSTRAINT IF EXISTS rab_items_kategori_check;
ALTER TABLE public.boq_items DROP CONSTRAINT IF EXISTS boq_items_kategori_check;
ALTER TABLE public.backup_volumes DROP CONSTRAINT IF EXISTS backup_volumes_kategori_check;
ALTER TABLE public.schedule_milestones DROP CONSTRAINT IF EXISTS schedule_milestones_kategori_check;
ALTER TABLE public.project_tasks DROP CONSTRAINT IF EXISTS project_tasks_kategori_check;
ALTER TABLE public.manpower DROP CONSTRAINT IF EXISTS manpower_divisi_check;
ALTER TABLE public.materials DROP CONSTRAINT IF EXISTS materials_kategori_check;
ALTER TABLE public.procurement_orders DROP CONSTRAINT IF EXISTS procurement_orders_kategori_check;
ALTER TABLE public.finance_entries DROP CONSTRAINT IF EXISTS finance_entries_kategori_check;

-- -----------------------------------------------------------------------------
-- 8. AKTIFKAN ROW LEVEL SECURITY (RLS) DI SEMUA TABEL
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_database_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ahsp_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rab_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.boq_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_volumes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.progress_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deadlines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manpower ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.equipment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 9. KEBIJAKAN RLS (HANYA PENGGUNA TERAUTENTIKASI)
-- -----------------------------------------------------------------------------
-- Bersihkan nama policy lama agar tidak terjadi duplikasi/konflik
DROP POLICY IF EXISTS "projects_insert_admin" ON public.projects;
DROP POLICY IF EXISTS "projects_delete_admin" ON public.projects;
DROP POLICY IF EXISTS "price_db_select_auth" ON public.price_database_items;
DROP POLICY IF EXISTS "price_db_write_auth" ON public.price_database_items;
DROP POLICY IF EXISTS "price_db_update_admin_or_owner" ON public.price_database_items;
DROP POLICY IF EXISTS "price_db_delete_admin_or_owner" ON public.price_database_items;
DROP POLICY IF EXISTS "ahsp_select_auth" ON public.ahsp_items;
DROP POLICY IF EXISTS "ahsp_write_admin" ON public.ahsp_items;
DROP POLICY IF EXISTS "vendors_select_auth" ON public.vendors;
DROP POLICY IF EXISTS "vendors_manage_admin" ON public.vendors;
DROP POLICY IF EXISTS "equipment_select_auth" ON public.equipment;
DROP POLICY IF EXISTS "equipment_manage_admin" ON public.equipment;
DROP POLICY IF EXISTS "manpower_select" ON public.manpower;
DROP POLICY IF EXISTS "manpower_write" ON public.manpower;
DROP POLICY IF EXISTS "manpower_update" ON public.manpower;
DROP POLICY IF EXISTS "manpower_delete" ON public.manpower;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'rab_items', 'boq_items', 'backup_volumes', 'schedule_milestones',
    'project_tasks', 'progress_logs', 'attendance_logs', 'materials',
    'procurement_orders', 'finance_entries', 'documents'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_select_member', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_insert_editor', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_update_editor', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_delete_editor', tbl);
  END LOOP;
END;
$$;

-- PROFILES
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin" ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS "profiles_update_own_safe" ON public.profiles;
CREATE POLICY "profiles_update_own_safe" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (
    auth.uid() = id
    AND role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid())
    AND allowed_routes IS NOT DISTINCT FROM (SELECT p.allowed_routes FROM public.profiles p WHERE p.id = auth.uid())
  );

DROP POLICY IF EXISTS "profiles_admin_all" ON public.profiles;
CREATE POLICY "profiles_admin_all" ON public.profiles
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- PROJECTS
DROP POLICY IF EXISTS "projects_select_member" ON public.projects;
CREATE POLICY "projects_select_member" ON public.projects
  FOR SELECT TO authenticated
  USING (public.has_project_access(id) OR created_by = auth.uid());

DROP POLICY IF EXISTS "projects_insert_auth" ON public.projects;
CREATE POLICY "projects_insert_auth" ON public.projects
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "projects_update_editor" ON public.projects;
CREATE POLICY "projects_update_editor" ON public.projects
  FOR UPDATE TO authenticated
  USING (public.can_edit_project(id) OR (created_by = auth.uid() AND public.is_editor_or_above()))
  WITH CHECK (public.can_edit_project(id) OR (created_by = auth.uid() AND public.is_editor_or_above()));

DROP POLICY IF EXISTS "projects_delete_owner_or_admin" ON public.projects;
CREATE POLICY "projects_delete_owner_or_admin" ON public.projects
  FOR DELETE TO authenticated
  USING (public.is_admin() OR (created_by = auth.uid() AND public.is_editor_or_above()));

-- PROJECT MEMBERS
DROP POLICY IF EXISTS "project_members_select" ON public.project_members;
CREATE POLICY "project_members_select" ON public.project_members
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "project_members_manage_admin" ON public.project_members;
CREATE POLICY "project_members_manage_admin" ON public.project_members
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- TABEL REFERENSI PERUSAHAAN (price_database_items, ahsp_items, vendors)
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['price_database_items', 'ahsp_items', 'vendors']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_select_auth', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_insert_owner', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_update_owner', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_delete_owner', tbl);

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (auth.uid() = created_by OR public.is_admin());',
      tbl || '_select_auth', tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_admin() OR (auth.uid() = created_by AND public.is_editor_or_above()));',
      tbl || '_insert_owner', tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.is_admin() OR (auth.uid() = created_by AND public.is_editor_or_above())) WITH CHECK (public.is_admin() OR (auth.uid() = created_by AND public.is_editor_or_above()));',
      tbl || '_update_owner', tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.is_admin() OR (auth.uid() = created_by AND public.is_editor_or_above()));',
      tbl || '_delete_owner', tbl
    );
  END LOOP;
END;
$$;

-- TABEL OPERASIONAL (project_id opsional; jika terkait proyek ikuti project_members, jika null ikuti pemilik created_by/admin; viewer selalu baca-saja)
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'rab_items',
    'boq_items',
    'backup_volumes',
    'schedule_milestones',
    'project_tasks',
    'progress_logs',
    'deadlines',
    'field_activities',
    'manpower',
    'attendance_logs',
    'materials',
    'equipment',
    'procurement_orders',
    'finance_entries',
    'documents'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_select_policy', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_insert_policy', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_update_policy', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_delete_policy', tbl);

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_admin() OR created_by = auth.uid() OR (project_id IS NOT NULL AND public.has_project_access(project_id)));',
      tbl || '_select_policy', tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_admin() OR (public.is_editor_or_above() AND created_by = auth.uid() AND (project_id IS NULL OR public.can_edit_project(project_id))));',
      tbl || '_insert_policy', tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.is_admin() OR (public.is_editor_or_above() AND (created_by = auth.uid() OR (project_id IS NOT NULL AND public.can_edit_project(project_id))))) WITH CHECK (public.is_admin() OR (public.is_editor_or_above() AND (created_by = auth.uid() OR (project_id IS NOT NULL AND public.can_edit_project(project_id)))));',
      tbl || '_update_policy', tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.is_admin() OR (public.is_editor_or_above() AND (created_by = auth.uid() OR (project_id IS NOT NULL AND public.can_edit_project(project_id)))));',
      tbl || '_delete_policy', tbl
    );
  END LOOP;
END;
$$;

-- -----------------------------------------------------------------------------
-- 10. STORAGE BUCKET ARSIP DOKUMEN (project-documents)
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('project-documents', 'project-documents', false, 26214400)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "project_docs_select_auth" ON storage.objects;
DROP POLICY IF EXISTS "project_docs_insert_editor" ON storage.objects;
DROP POLICY IF EXISTS "project_docs_update_editor" ON storage.objects;
DROP POLICY IF EXISTS "project_docs_delete_editor" ON storage.objects;

CREATE POLICY "project_docs_select_auth"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'project-documents');

CREATE POLICY "project_docs_insert_editor"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'project-documents' AND (public.is_admin() OR public.is_editor_or_above()));

CREATE POLICY "project_docs_update_editor"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'project-documents' AND (public.is_admin() OR public.is_editor_or_above()))
  WITH CHECK (bucket_id = 'project-documents' AND (public.is_admin() OR public.is_editor_or_above()));

CREATE POLICY "project_docs_delete_editor"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'project-documents' AND (public.is_admin() OR public.is_editor_or_above()));

-- -----------------------------------------------------------------------------
-- 11. TABEL PERMINTAAN MATERIAL (material_requests)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.material_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  nomor_request TEXT NOT NULL,
  tanggal_request DATE NOT NULL DEFAULT CURRENT_DATE,
  tanggal_dibutuhkan DATE,
  material_id UUID REFERENCES public.materials(id) ON DELETE SET NULL,
  material_kode TEXT NOT NULL DEFAULT '',
  nama_material TEXT NOT NULL,
  kategori TEXT NOT NULL DEFAULT 'Struktur',
  satuan TEXT NOT NULL DEFAULT 'unit',
  jumlah NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (jumlah >= 0),
  estimasi_harga NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (estimasi_harga >= 0),
  prioritas TEXT NOT NULL DEFAULT 'Normal'
    CHECK (prioritas IN ('Normal', 'Mendesak', 'Kritis')),
  pemohon TEXT NOT NULL DEFAULT '',
  area_pekerjaan TEXT NOT NULL DEFAULT '',
  catatan TEXT NOT NULL DEFAULT '',
  alasan_penolakan TEXT,
  status TEXT NOT NULL DEFAULT 'Menunggu'
    CHECK (status IN ('Menunggu', 'Disetujui', 'Diproses PO', 'Diterima', 'Ditolak')),
  nomor_po TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_material_requests_project ON public.material_requests(project_id);

ALTER TABLE public.material_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS material_requests_select_policy ON public.material_requests;
DROP POLICY IF EXISTS material_requests_insert_policy ON public.material_requests;
DROP POLICY IF EXISTS material_requests_update_policy ON public.material_requests;
DROP POLICY IF EXISTS material_requests_delete_policy ON public.material_requests;

CREATE POLICY material_requests_select_policy
  ON public.material_requests FOR SELECT TO authenticated
  USING (public.is_admin() OR created_by = auth.uid() OR (project_id IS NOT NULL AND public.has_project_access(project_id)));

CREATE POLICY material_requests_insert_policy
  ON public.material_requests FOR INSERT TO authenticated
  WITH CHECK (public.is_admin() OR (public.is_editor_or_above() AND created_by = auth.uid() AND (project_id IS NULL OR public.can_edit_project(project_id))));

CREATE POLICY material_requests_update_policy
  ON public.material_requests FOR UPDATE TO authenticated
  USING (public.is_admin() OR (public.is_editor_or_above() AND (created_by = auth.uid() OR (project_id IS NOT NULL AND public.can_edit_project(project_id)))))
  WITH CHECK (public.is_admin() OR (public.is_editor_or_above() AND (created_by = auth.uid() OR (project_id IS NOT NULL AND public.can_edit_project(project_id)))));

CREATE POLICY material_requests_delete_policy
  ON public.material_requests FOR DELETE TO authenticated
  USING (public.is_admin() OR (public.is_editor_or_above() AND (created_by = auth.uid() OR (project_id IS NOT NULL AND public.can_edit_project(project_id)))));

-- =============================================================================
-- SELESAI!
-- Setelah membuat user pertama di Supabase Auth -> Users, jalankan perintah ini
-- (ganti email sesuai akun Anda) untuk menjadikannya super_admin:
--
-- UPDATE public.profiles
-- SET role = 'super_admin', jabatan = 'Super Admin'
-- WHERE email = 'email-anda@domain.com';
-- =============================================================================
