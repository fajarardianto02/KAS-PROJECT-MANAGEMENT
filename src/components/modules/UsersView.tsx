import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LayoutGrid,
  Lock,
  Pencil,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  AppUserRole,
  NavRoute,
  ProfileRecord,
  Project,
  ProjectMemberRecord,
  ProjectMemberRole,
  UserProfile,
} from '../../types';
import { isSupabaseConfigured, registerUserAccount } from '../../lib/supabase';
import { dbSync } from '../../lib/supabaseSync';
import {
  ALL_NAV_ROUTES,
  ALL_ROUTE_PERMISSIONS,
  DEFAULT_ROLE_ROUTES,
  ROUTE_GROUPS,
  getEffectiveAllowedRoutes,
  loadLocalRoutePermissionsMap,
} from '../../utils/permissions';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';

export interface UsersViewProps {
  authUserId: string | null;
  currentUser: UserProfile;
  projects: Project[];
  activeProjectId: string | null;
  onCurrentUserPermissionsChange?: (role: AppUserRole, allowedRoutes: NavRoute[] | null) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

const ROLE_META: Record<
  AppUserRole,
  { label: string; desc: string; tone: string }
> = {
  super_admin: {
    label: 'Super Admin',
    desc: 'Akses penuh semua proyek, keuangan, dan manajemen pengguna',
    tone: 'text-amber-400',
  },
  project_manager: {
    label: 'Project Manager',
    desc: 'Mengelola semua proyek, jadwal, tim, dan anggota proyek',
    tone: 'text-emerald-400',
  },
  estimator: {
    label: 'Estimator',
    desc: 'Fokus RAB, BOQ, AHSP, dan Backup Volume pada proyek ditugaskan',
    tone: 'text-sky-400',
  },
  finance: {
    label: 'Finance',
    desc: 'Fokus buku kas, termin, payroll, dan PO pada proyek ditugaskan',
    tone: 'text-violet-300',
  },
  site_engineer: {
    label: 'Site Engineer',
    desc: 'Fokus progres lapangan, logistik, dan absensi proyek ditugaskan',
    tone: 'text-cyan-300',
  },
  viewer: {
    label: 'Viewer',
    desc: 'Hanya baca pada proyek yang ditugaskan',
    tone: 'text-slate-300',
  },
};

const ROLE_KEYS: AppUserRole[] = [
  'super_admin',
  'project_manager',
  'estimator',
  'finance',
  'site_engineer',
  'viewer',
];

const MEMBER_ROLE_LABELS: Record<ProjectMemberRole, string> = {
  manager: 'Manager (Kelola Proyek)',
  editor: 'Editor (Ubah Data)',
  viewer: 'Viewer (Lihat Saja)',
};

const MEMBER_ROLE_KEYS: ProjectMemberRole[] = ['manager', 'editor', 'viewer'];

function isAdminRole(role?: AppUserRole): boolean {
  return role === 'super_admin' || role === 'project_manager';
}

function generateSecurePassword(length = 12): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

function getInitials(name: string, email: string): string {
  const clean = (name || email).trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase() || 'PG';
}

export function UsersView({
  authUserId,
  currentUser,
  projects,
  activeProjectId,
  onCurrentUserPermissionsChange,
  onNotify,
}: UsersViewProps) {
  const [tab, setTab] = useState<'users' | 'projects'>('users');
  const [profiles, setProfiles] = useState<ProfileRecord[]>([]);
  const [members, setMembers] = useState<ProjectMemberRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | AppUserRole>('ALL');
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    activeProjectId ?? projects[0]?.id ?? '',
  );
  const [addMemberUserId, setAddMemberUserId] = useState('');
  const [addMemberRole, setAddMemberRole] = useState<ProjectMemberRole>('editor');

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createForm, setCreateForm] = useState({
    fullName: '',
    email: '',
    password: '',
    jabatan: 'Staf Proyek',
    phone: '',
    role: 'viewer' as AppUserRole,
    projectIds: [] as string[],
    projectMemberRole: 'editor' as ProjectMemberRole,
  });

  const [editTarget, setEditTarget] = useState<ProfileRecord | null>(null);
  const [editForm, setEditForm] = useState({
    fullName: '',
    jabatan: '',
    phone: '',
    role: 'viewer' as AppUserRole,
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const [assignTarget, setAssignTarget] = useState<ProfileRecord | null>(null);
  const [assignDraft, setAssignDraft] = useState<Record<string, ProjectMemberRole>>({});
  const [savingAssign, setSavingAssign] = useState(false);

  const [pagesTarget, setPagesTarget] = useState<ProfileRecord | null>(null);
  const [pagesDraft, setPagesDraft] = useState<NavRoute[]>([]);
  const [pagesUseDefault, setPagesUseDefault] = useState(true);
  const [savingPages, setSavingPages] = useState(false);
  const [pagesColumnMissing, setPagesColumnMissing] = useState(false);
  const [copiedPagesSql, setCopiedPagesSql] = useState(false);

  const [removeMemberTarget, setRemoveMemberTarget] = useState<{
    projectId: string;
    projectName: string;
    userId: string;
    userName: string;
  } | null>(null);

  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [lastCreatedInfo, setLastCreatedInfo] = useState<{
    email: string;
    fullName: string;
    role: AppUserRole;
    emailConfirmed: boolean;
  } | null>(null);

  const fetchData = useCallback(async () => {
    if (!isSupabaseConfigured) {
      const localMap = loadLocalRoutePermissionsMap();
      const localId = authUserId ?? 'local-admin';
      setProfiles([
        {
          id: localId,
          email: currentUser.email,
          fullName: currentUser.nama,
          role: 'super_admin',
          jabatan: currentUser.jabatan,
          phone: '',
          allowedRoutes: localMap[localId] ?? null,
          createdAt: new Date().toISOString(),
        },
      ]);
      setMembers([]);
      setLoadError(null);
      return;
    }

    setLoading(true);
    setLoadError(null);
    try {
      const res = await dbSync.fetchUsersAndMembers();
      setProfiles(res.profiles);
      setMembers(res.members);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal memuat daftar pengguna dari Supabase.';
      setLoadError(msg);
    } finally {
      setLoading(false);
    }
  }, [authUserId, currentUser.email, currentUser.jabatan, currentUser.nama]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (!selectedProjectId && (activeProjectId || projects[0]?.id)) {
      setSelectedProjectId(activeProjectId ?? projects[0]?.id ?? '');
    }
  }, [activeProjectId, projects, selectedProjectId]);

  const currentProfile = useMemo(
    () =>
      profiles.find((p) => p.id === authUserId) ??
      profiles.find((p) => p.email.toLowerCase() === currentUser.email.toLowerCase()) ??
      null,
    [profiles, authUserId, currentUser.email],
  );

  const canManageUsers = !isSupabaseConfigured || isAdminRole(currentProfile?.role);

  const membersByUser = useMemo(() => {
    const map = new Map<string, ProjectMemberRecord[]>();
    for (const m of members) {
      const arr = map.get(m.userId) ?? [];
      arr.push(m);
      map.set(m.userId, arr);
    }
    return map;
  }, [members]);

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return profiles.filter((p) => {
      const matchRole = roleFilter === 'ALL' || p.role === roleFilter;
      const matchQ =
        !q ||
        p.fullName.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        p.jabatan.toLowerCase().includes(q);
      return matchRole && matchQ;
    });
  }, [profiles, search, roleFilter]);

  const stats = useMemo(() => {
    const admins = profiles.filter((p) => isAdminRole(p.role)).length;
    const staff = profiles.length - admins;
    return {
      total: profiles.length,
      admins,
      staff,
      assignments: members.length,
    };
  }, [profiles, members]);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? projects[0],
    [projects, selectedProjectId],
  );

  const selectedProjectMembers = useMemo(() => {
    if (!selectedProject) return [];
    return members
      .filter((m) => m.projectId === selectedProject.id)
      .map((m) => ({
        member: m,
        profile: profiles.find((p) => p.id === m.userId) ?? null,
      }))
      .filter((item) => item.profile !== null);
  }, [members, profiles, selectedProject]);

  const unassignedProfilesForProject = useMemo(() => {
    if (!selectedProject) return [];
    const assignedSet = new Set(
      members.filter((m) => m.projectId === selectedProject.id).map((m) => m.userId),
    );
    return profiles.filter((p) => !isAdminRole(p.role) && !assignedSet.has(p.id));
  }, [members, profiles, selectedProject]);

  const openCreateModal = () => {
    setCreateError(null);
    setLastCreatedInfo(null);
    setShowCreatePassword(false);
    setCreateForm({
      fullName: '',
      email: '',
      password: generateSecurePassword(12),
      jabatan: 'Staf Proyek',
      phone: '',
      role: 'site_engineer',
      projectIds: activeProjectId ? [activeProjectId] : [],
      projectMemberRole: 'editor',
    });
    setCreateOpen(true);
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    const email = createForm.email.trim().toLowerCase();
    const fullName = createForm.fullName.trim();
    const password = createForm.password;

    if (!fullName) {
      setCreateError('Nama lengkap wajib diisi.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setCreateError('Masukkan alamat email yang valid.');
      return;
    }
    if (password.length < 8) {
      setCreateError('Kata sandi minimal 8 karakter.');
      return;
    }

    if (!isSupabaseConfigured) {
      const localId = `USR-${Date.now()}`;
      setProfiles((prev) => [
        ...prev,
        {
          id: localId,
          email,
          fullName,
          role: createForm.role,
          jabatan: createForm.jabatan.trim() || 'Staf Proyek',
          phone: createForm.phone.trim(),
          createdAt: new Date().toISOString(),
        },
      ]);
      if (!isAdminRole(createForm.role) && createForm.projectIds.length > 0) {
        const added = createForm.projectIds.map((pid) => ({
          id: `MEM-${Date.now()}-${pid}`,
          projectId: pid,
          userId: localId,
          memberRole: createForm.projectMemberRole,
          createdAt: new Date().toISOString(),
        }));
        setMembers((prev) => [...prev, ...added]);
      }
      setLastCreatedInfo({
        email,
        fullName,
        role: createForm.role,
        emailConfirmed: true,
      });
      onNotify(`Pengguna "${fullName}" ditambahkan (mode lokal).`);
      setCreateForm((prev) => ({ ...prev, password: '' }));
      return;
    }

    setCreating(true);
    try {
      const result = await registerUserAccount({ email, password, fullName });
      if (result.error || !result.userId) {
        setCreateError(result.error ?? 'Gagal mendaftarkan pengguna.');
        return;
      }

      // Beri jeda singkat agar trigger handle_new_user selesai membuat baris profiles
      await new Promise((resolve) => window.setTimeout(resolve, 450));

      let profileSynced = true;
      try {
        await dbSync.updateUserProfile(
          result.userId,
          {
            fullName,
            jabatan: createForm.jabatan.trim() || 'Staf Proyek',
            phone: createForm.phone.trim(),
            role: createForm.role,
          },
          authUserId,
        );

        if (!isAdminRole(createForm.role) && createForm.projectIds.length > 0) {
          for (const pid of createForm.projectIds) {
            await dbSync.upsertProjectMember(
              pid,
              result.userId,
              createForm.projectMemberRole,
              authUserId,
            );
          }
        }
      } catch {
        profileSynced = false;
      }

      await fetchData();
      setLastCreatedInfo({
        email,
        fullName,
        role: createForm.role,
        emailConfirmed: result.emailConfirmed,
      });
      // Kosongkan kata sandi dari state setelah berhasil didaftarkan
      setCreateForm((prev) => ({ ...prev, password: '' }));

      if (profileSynced) {
        onNotify(`Akun "${fullName}" berhasil didaftarkan.`);
      } else {
        onNotify(
          `Akun terdaftar. Silakan muat ulang atau atur role setelah email dikonfirmasi.`,
          'info',
        );
      }
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (p: ProfileRecord) => {
    setEditTarget(p);
    setEditForm({
      fullName: p.fullName,
      jabatan: p.jabatan,
      phone: p.phone,
      role: p.role,
    });
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    if (!editForm.fullName.trim()) return;

    const isSelf = editTarget.id === authUserId;
    if (isSelf && isAdminRole(editTarget.role) && !isAdminRole(editForm.role)) {
      onNotify(
        'Tidak dapat menurunkan role admin milik Anda sendiri agar tidak terkunci dari sistem.',
        'warning',
      );
      return;
    }

    if (!isSupabaseConfigured) {
      setProfiles((prev) =>
        prev.map((p) =>
          p.id === editTarget.id
            ? {
                ...p,
                fullName: editForm.fullName.trim(),
                jabatan: editForm.jabatan.trim() || 'Staf Proyek',
                phone: editForm.phone.trim(),
                role: editForm.role,
              }
            : p,
        ),
      );
      onNotify(`Profil "${editForm.fullName.trim()}" diperbarui.`);
      setEditTarget(null);
      return;
    }

    setSavingEdit(true);
    try {
      await dbSync.updateUserProfile(
        editTarget.id,
        {
          fullName: editForm.fullName,
          jabatan: editForm.jabatan,
          phone: editForm.phone,
          role: editForm.role,
        },
        authUserId,
      );
      setProfiles((prev) =>
        prev.map((p) =>
          p.id === editTarget.id
            ? {
                ...p,
                fullName: editForm.fullName.trim(),
                jabatan: editForm.jabatan.trim() || 'Staf Proyek',
                phone: editForm.phone.trim(),
                role: editForm.role,
              }
            : p,
        ),
      );
      onNotify(`Profil & role "${editForm.fullName.trim()}" diperbarui.`);
      setEditTarget(null);
    } catch {
      onNotify('Gagal menyimpan perubahan profil. Pastikan Anda memiliki izin admin.', 'warning');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleQuickRoleChange = async (profile: ProfileRecord, nextRole: AppUserRole) => {
    if (profile.role === nextRole) return;
    if (profile.id === authUserId && isAdminRole(profile.role) && !isAdminRole(nextRole)) {
      onNotify(
        'Tidak dapat menurunkan role admin milik Anda sendiri agar tidak terkunci dari sistem.',
        'warning',
      );
      return;
    }

    if (!isSupabaseConfigured) {
      setProfiles((prev) =>
        prev.map((p) => (p.id === profile.id ? { ...p, role: nextRole } : p)),
      );
      if (profile.id === (authUserId ?? 'local-admin')) {
        onCurrentUserPermissionsChange?.(nextRole, profile.allowedRoutes ?? null);
      }
      onNotify(`Role ${profile.fullName} diubah ke ${ROLE_META[nextRole].label}.`);
      return;
    }

    try {
      await dbSync.updateUserProfile(profile.id, { role: nextRole }, authUserId);
      setProfiles((prev) =>
        prev.map((p) => (p.id === profile.id ? { ...p, role: nextRole } : p)),
      );
      if (profile.id === authUserId) {
        onCurrentUserPermissionsChange?.(nextRole, profile.allowedRoutes ?? null);
      }
      onNotify(`Role ${profile.fullName} diubah ke ${ROLE_META[nextRole].label}.`);
    } catch {
      onNotify('Gagal mengubah role pengguna.', 'warning');
    }
  };

  const openPagesModal = (profile: ProfileRecord) => {
    setPagesTarget(profile);
    const hasCustom = Array.isArray(profile.allowedRoutes);
    setPagesUseDefault(!hasCustom);
    setPagesDraft(getEffectiveAllowedRoutes(profile.role, hasCustom ? profile.allowedRoutes : null));
  };

  const toggleRouteInDraft = (route: NavRoute) => {
    if (!pagesTarget) return;
    // Lindungi Super Admin agar tidak mengunci dirinya dari menu Pengguna & Akses
    if (pagesTarget.role === 'super_admin' && route === 'users') {
      onNotify('Akses "Pengguna & Akses" dikunci aktif untuk Super Admin.', 'info');
      return;
    }
    setPagesUseDefault(false);
    setPagesDraft((prev) =>
      prev.includes(route) ? prev.filter((r) => r !== route) : [...prev, route],
    );
  };

  const toggleGroupRoutes = (group: string) => {
    if (!pagesTarget) return;
    const groupRoutes = ALL_ROUTE_PERMISSIONS.filter((r) => r.group === group).map((r) => r.id);
    const allSelected = groupRoutes.every((r) => pagesDraft.includes(r));
    setPagesUseDefault(false);
    setPagesDraft((prev) => {
      if (allSelected) {
        return prev.filter(
          (r) => !groupRoutes.includes(r) || (pagesTarget.role === 'super_admin' && r === 'users'),
        );
      }
      const next = new Set([...prev, ...groupRoutes]);
      return Array.from(next);
    });
  };

  const handleSavePages = async () => {
    if (!pagesTarget) return;
    const nextRoutes: NavRoute[] | null = pagesUseDefault
      ? null
      : pagesTarget.role === 'super_admin' && !pagesDraft.includes('users')
      ? [...pagesDraft, 'users']
      : pagesDraft;

    setSavingPages(true);
    try {
      const { syncedToDb } = await dbSync.updateUserAllowedRoutes(
        pagesTarget.id,
        nextRoutes,
        authUserId,
      );
      if (isSupabaseConfigured && !syncedToDb) {
        setPagesColumnMissing(true);
      } else if (syncedToDb) {
        setPagesColumnMissing(false);
      }

      setProfiles((prev) =>
        prev.map((p) => (p.id === pagesTarget.id ? { ...p, allowedRoutes: nextRoutes } : p)),
      );
      const isSelf =
        pagesTarget.id === authUserId ||
        (!isSupabaseConfigured && pagesTarget.id === (authUserId ?? 'local-admin'));
      if (isSelf) {
        onCurrentUserPermissionsChange?.(pagesTarget.role, nextRoutes);
      }

      onNotify(
        isSupabaseConfigured && !syncedToDb
          ? `Izin halaman "${pagesTarget.fullName}" disimpan lokal. Jalankan migrasi SQL agar tersinkron ke semua perangkat.`
          : `Izin halaman "${pagesTarget.fullName}" berhasil disimpan.`,
        isSupabaseConfigured && !syncedToDb ? 'info' : 'success',
      );
      setPagesTarget(null);
    } catch {
      onNotify('Gagal menyimpan izin halaman pengguna.', 'warning');
    } finally {
      setSavingPages(false);
    }
  };

  const openAssignModal = (profile: ProfileRecord) => {
    const draft: Record<string, ProjectMemberRole> = {};
    for (const m of members) {
      if (m.userId === profile.id) {
        draft[m.projectId] = m.memberRole;
      }
    }
    setAssignDraft(draft);
    setAssignTarget(profile);
  };

  const handleSaveAssign = async () => {
    if (!assignTarget) return;
    const existing = members.filter((m) => m.userId === assignTarget.id);
    const existingMap = new Map(existing.map((m) => [m.projectId, m.memberRole]));

    if (!isSupabaseConfigured) {
      setMembers((prev) => {
        const others = prev.filter((m) => m.userId !== assignTarget.id);
        const updated = Object.entries(assignDraft).map(([projectId, memberRole]) => ({
          id: `MEM-${projectId}-${assignTarget.id}`,
          projectId,
          userId: assignTarget.id,
          memberRole,
          createdAt: new Date().toISOString(),
        }));
        return [...others, ...updated];
      });
      onNotify(`Akses proyek "${assignTarget.fullName}" diperbarui.`);
      setAssignTarget(null);
      return;
    }

    setSavingAssign(true);
    try {
      for (const p of projects) {
        const nextRole = assignDraft[p.id];
        const prevRole = existingMap.get(p.id);
        if (nextRole && nextRole !== prevRole) {
          await dbSync.upsertProjectMember(p.id, assignTarget.id, nextRole, authUserId);
        } else if (!nextRole && prevRole) {
          await dbSync.deleteProjectMember(p.id, assignTarget.id, authUserId);
        }
      }
      await fetchData();
      onNotify(`Akses proyek "${assignTarget.fullName}" berhasil disimpan.`);
      setAssignTarget(null);
    } catch {
      onNotify('Gagal menyimpan akses proyek.', 'warning');
    } finally {
      setSavingAssign(false);
    }
  };

  const handleAddMemberToProject = async () => {
    if (!selectedProject || !addMemberUserId) return;
    const targetUser = profiles.find((p) => p.id === addMemberUserId);
    if (!targetUser) return;

    if (!isSupabaseConfigured) {
      setMembers((prev) => [
        ...prev.filter(
          (m) => !(m.projectId === selectedProject.id && m.userId === addMemberUserId),
        ),
        {
          id: `MEM-${Date.now()}`,
          projectId: selectedProject.id,
          userId: addMemberUserId,
          memberRole: addMemberRole,
          createdAt: new Date().toISOString(),
        },
      ]);
      setAddMemberUserId('');
      onNotify(`${targetUser.fullName} ditambahkan ke proyek.`);
      return;
    }

    try {
      await dbSync.upsertProjectMember(
        selectedProject.id,
        addMemberUserId,
        addMemberRole,
        authUserId,
      );
      await fetchData();
      setAddMemberUserId('');
      onNotify(`${targetUser.fullName} ditambahkan ke ${selectedProject.nama}.`);
    } catch {
      onNotify('Gagal menambahkan anggota ke proyek.', 'warning');
    }
  };

  const handleUpdateMemberRole = async (
    projectId: string,
    userId: string,
    nextRole: ProjectMemberRole,
  ) => {
    if (!isSupabaseConfigured) {
      setMembers((prev) =>
        prev.map((m) =>
          m.projectId === projectId && m.userId === userId
            ? { ...m, memberRole: nextRole }
            : m,
        ),
      );
      onNotify('Peran anggota proyek diperbarui.');
      return;
    }

    try {
      await dbSync.upsertProjectMember(projectId, userId, nextRole, authUserId);
      setMembers((prev) =>
        prev.map((m) =>
          m.projectId === projectId && m.userId === userId
            ? { ...m, memberRole: nextRole }
            : m,
        ),
      );
      onNotify('Peran anggota proyek diperbarui.');
    } catch {
      onNotify('Gagal memperbarui peran anggota.', 'warning');
    }
  };

  const handleConfirmRemoveMember = async () => {
    if (!removeMemberTarget) return;
    const { projectId, userId, userName, projectName } = removeMemberTarget;
    setRemoveMemberTarget(null);

    if (!isSupabaseConfigured) {
      setMembers((prev) =>
        prev.filter((m) => !(m.projectId === projectId && m.userId === userId)),
      );
      onNotify(`${userName} dihapus dari ${projectName}.`, 'warning');
      return;
    }

    try {
      await dbSync.deleteProjectMember(projectId, userId, authUserId);
      setMembers((prev) =>
        prev.filter((m) => !(m.projectId === projectId && m.userId === userId)),
      );
      onNotify(`${userName} dihapus dari ${projectName}.`, 'warning');
    } catch {
      onNotify('Gagal menghapus anggota proyek.', 'warning');
    }
  };

  const escapedSqlEmail = (currentUser.email || 'email-anda@domain.com').replace(/'/g, "''");
  const bootstrapSql = `UPDATE public.profiles\nSET role = 'super_admin', jabatan = 'Super Admin'\nWHERE email = '${escapedSqlEmail}';`;

  const handleCopyText = async (text: string, type: 'sql' | 'creds') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'sql') {
        setCopiedSql(true);
        window.setTimeout(() => setCopiedSql(false), 1800);
      } else {
        setCopiedCreds(true);
        window.setTimeout(() => setCopiedCreds(false), 1800);
      }
      onNotify('Berhasil disalin ke clipboard.', 'info');
    } catch {
      onNotify('Tidak dapat menyalin otomatis. Silakan blok dan salin manual.', 'warning');
    }
  };

  return (
    <div className="space-y-5 kas-fade-in">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">
            Manajemen Pengguna &amp; Akses
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Daftarkan akun login tim, atur hak akses role (RBAC), dan tentukan penugasan proyek.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void fetchData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#1E3552] bg-[#0A1829] text-xs font-medium text-slate-200 hover:border-amber-400/60 hover:text-white cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>
          {canManageUsers && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-4 h-4" />
              Daftarkan Pengguna
            </button>
          )}
        </div>
      </div>

      {/* Mode Info Banner jika non-admin di Supabase */}
      {isSupabaseConfigured && !loading && currentProfile && !canManageUsers && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs leading-relaxed text-amber-100/90">
              <div className="font-semibold text-sm text-amber-300">
                Akun Anda saat ini berperan: {ROLE_META[currentProfile.role]?.label ?? currentProfile.role}
              </div>
              <p>
                Hanya <strong className="text-white">Super Admin</strong> atau{' '}
                <strong className="text-white">Project Manager</strong> yang dapat melihat seluruh pengguna,
                mengubah role, dan mengatur anggota proyek. Jika ini akun pertama Anda, jalankan perintah
                berikut sekali saja di <strong className="text-white">Supabase Dashboard → SQL Editor</strong>:
              </p>
            </div>
          </div>
          <div className="relative rounded-lg bg-[#060E1B] border border-[#1E3552] p-3 font-mono text-[11.5px] text-amber-200 overflow-x-auto">
            <pre className="whitespace-pre">{bootstrapSql}</pre>
            <button
              type="button"
              onClick={() => void handleCopyText(bootstrapSql, 'sql')}
              className="absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded bg-[#10223A] border border-[#243E61] text-[11px] text-slate-200 hover:text-amber-300 cursor-pointer"
            >
              {copiedSql ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {copiedSql ? 'Disalin' : 'Salin'}
            </button>
          </div>
        </div>
      )}

      {!isSupabaseConfigured && (
        <div className="rounded-xl border border-sky-500/35 bg-sky-500/10 px-4 py-3 text-xs text-sky-200 flex items-start gap-2.5">
          <Shield className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
          <span>
            Mode pratinjau lokal aktif (Supabase belum terhubung). Perubahan daftar pengguna di sini
            bersifat simulasi sementara hingga variabel lingkungan Supabase dikonfigurasi.
          </span>
        </div>
      )}

      {loadError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {loadError}
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="kas-card rounded-xl p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Pengguna</span>
            <Users className="w-4 h-4 text-sky-400" />
          </div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums">
            {stats.total}
          </div>
          <div className="text-[11.5px] text-slate-400">
            Terdaftar di tabel profil akun
          </div>
        </div>

        <div className="kas-card rounded-xl p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Admin Penuh</span>
            <ShieldCheck className="w-4 h-4 text-amber-400" />
          </div>
          <div className="font-mono text-2xl font-bold text-amber-400 tabular-nums">
            {stats.admins}
          </div>
          <div className="text-[11.5px] text-slate-400">
            Super Admin &amp; Project Manager
          </div>
        </div>

        <div className="kas-card rounded-xl p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Staf Operasional</span>
            <Shield className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="font-mono text-2xl font-bold text-emerald-400 tabular-nums">
            {stats.staff}
          </div>
          <div className="text-[11.5px] text-slate-400">
            Estimator, Finance, Engineer, Viewer
          </div>
        </div>

        <div className="kas-card rounded-xl p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Penugasan Proyek</span>
            <Building2 className="w-4 h-4 text-violet-300" />
          </div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums">
            {stats.assignments}
          </div>
          <div className="text-[11.5px] text-slate-400">
            Relasi anggota pada {projects.length} proyek
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#081322] border border-[#1B2F4A]">
        <button
          type="button"
          onClick={() => setTab('users')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
            tab === 'users'
              ? 'bg-[#E8831A] text-[#110C04] font-semibold'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          Daftar Pengguna ({profiles.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('projects')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
            tab === 'projects'
              ? 'bg-[#E8831A] text-[#110C04] font-semibold'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Building2 className="w-3.5 h-3.5" />
          Anggota per Proyek
        </button>
      </div>

      {/* TAB 1: DAFTAR PENGGUNA */}
      {tab === 'users' && (
        <div className="space-y-4">
          <div className="kas-card rounded-xl p-3 flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama, email, atau jabatan pengguna..."
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'ALL' | AppUserRole)}
              className="h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
            >
              <option value="ALL">Semua Role</option>
              {ROLE_KEYS.map((rk) => (
                <option key={rk} value={rk}>
                  {ROLE_META[rk].label}
                </option>
              ))}
            </select>
          </div>

          <div className="kas-card rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[980px] text-[12.5px]">
                <thead>
                  <tr className="bg-[#081424] border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                    <th className="py-3 px-4">Pengguna</th>
                    <th className="py-3 px-4">Jabatan &amp; Kontak</th>
                    <th className="py-3 px-4">Role Akun</th>
                    <th className="py-3 px-4">Izin Halaman</th>
                    <th className="py-3 px-4">Akses Proyek</th>
                    <th className="py-3 px-4 text-right w-20">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#152842]">
                  {filteredProfiles.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400">
                        {loading ? 'Memuat data pengguna...' : 'Belum ada pengguna yang sesuai.'}
                      </td>
                    </tr>
                  ) : (
                    filteredProfiles.map((p) => {
                      const isSelf = p.id === authUserId;
                      const admin = isAdminRole(p.role);
                      const assigned = membersByUser.get(p.id) ?? [];
                      const effectivePages = getEffectiveAllowedRoutes(p.role, p.allowedRoutes);
                      const isCustomPages = Array.isArray(p.allowedRoutes);
                      return (
                        <tr key={p.id} className="hover:bg-[#102038] transition-colors">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-full bg-[#132844] border border-[#243E61] text-amber-300 flex items-center justify-center text-xs font-bold shrink-0">
                                {getInitials(p.fullName, p.email)}
                              </div>
                              <div className="min-w-0">
                                <div className="font-medium text-white flex items-center gap-2">
                                  <span className="truncate">{p.fullName || p.email}</span>
                                  {isSelf && (
                                    <span className="text-[10.5px] font-semibold text-emerald-400">
                                      (Anda)
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11.5px] text-slate-400 truncate">
                                  {p.email}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="text-slate-200">{p.jabatan || '-'}</div>
                            {p.phone && (
                              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                                {p.phone}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            {canManageUsers ? (
                              <select
                                value={p.role}
                                onChange={(e) =>
                                  void handleQuickRoleChange(p, e.target.value as AppUserRole)
                                }
                                className={`h-8 rounded-md bg-[#081322] border border-[#1E3552] px-2.5 text-xs font-medium focus:outline-none focus:border-[#E8831A] ${ROLE_META[p.role].tone}`}
                              >
                                {ROLE_KEYS.map((rk) => (
                                  <option key={rk} value={rk} className="text-white bg-[#081322]">
                                    {ROLE_META[rk].label}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className={`font-semibold ${ROLE_META[p.role].tone}`}>
                                {ROLE_META[p.role].label}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-col gap-0.5">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs text-slate-200 tabular-nums">
                                  {effectivePages.length}/{ALL_NAV_ROUTES.length}
                                </span>
                                <span
                                  className={`text-[11px] ${
                                    isCustomPages ? 'text-amber-400 font-medium' : 'text-slate-400'
                                  }`}
                                >
                                  {isCustomPages ? 'Kustom' : 'Bawaan'}
                                </span>
                              </div>
                              {canManageUsers && (
                                <button
                                  type="button"
                                  onClick={() => openPagesModal(p)}
                                  className="inline-flex items-center gap-1 text-[11.5px] text-sky-400 hover:text-sky-300 font-medium cursor-pointer w-fit whitespace-nowrap"
                                >
                                  <LayoutGrid className="w-3 h-3" />
                                  Atur Halaman
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            {admin ? (
                              <span className="text-xs text-emerald-400 font-medium">
                                Semua proyek ({projects.length})
                              </span>
                            ) : (
                              <div className="flex flex-col gap-0.5">
                                <span className="text-xs text-slate-300 font-mono tabular-nums">
                                  {assigned.length} proyek
                                </span>
                                {canManageUsers && (
                                  <button
                                    type="button"
                                    onClick={() => openAssignModal(p)}
                                    className="text-[11.5px] text-amber-400 hover:text-amber-300 font-medium cursor-pointer w-fit whitespace-nowrap"
                                  >
                                    Atur Proyek
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {canManageUsers && (
                              <button
                                type="button"
                                onClick={() => openEditModal(p)}
                                className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer"
                                aria-label={`Edit ${p.fullName}`}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Legend Role */}
          <div className="kas-card rounded-xl p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 text-xs">
            {ROLE_KEYS.map((rk) => (
              <div key={rk} className="flex flex-col gap-0.5">
                <span className={`font-semibold ${ROLE_META[rk].tone}`}>
                  {ROLE_META[rk].label}
                </span>
                <span className="text-slate-400 leading-snug">{ROLE_META[rk].desc}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: ANGGOTA PER PROYEK */}
      {tab === 'projects' && (
        <div className="space-y-4">
          <div className="kas-card rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Building2 className="w-4 h-4 text-amber-400 shrink-0" />
              <select
                value={selectedProject?.id ?? ''}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-medium text-white focus:outline-none focus:border-[#E8831A] max-w-full sm:min-w-[300px]"
              >
                {projects.length === 0 ? (
                  <option value="">Belum ada proyek</option>
                ) : (
                  projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.kode} — {p.nama}
                    </option>
                  ))
                )}
              </select>
            </div>

            {canManageUsers && selectedProject && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={addMemberUserId}
                  onChange={(e) => setAddMemberUserId(e.target.value)}
                  className="h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
                >
                  <option value="">Pilih pengguna non-admin...</option>
                  {unassignedProfilesForProject.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName || u.email} ({ROLE_META[u.role].label})
                    </option>
                  ))}
                </select>
                <select
                  value={addMemberRole}
                  onChange={(e) => setAddMemberRole(e.target.value as ProjectMemberRole)}
                  className="h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
                >
                  {MEMBER_ROLE_KEYS.map((mr) => (
                    <option key={mr} value={mr}>
                      {MEMBER_ROLE_LABELS[mr]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!addMemberUserId}
                  onClick={() => void handleAddMemberToProject()}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Tambah
                </button>
              </div>
            )}
          </div>

          <div className="kas-card rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1B2F4A] text-xs text-slate-400">
              Catatan: Pengguna dengan role <strong className="text-amber-400">Super Admin</strong> atau{' '}
              <strong className="text-emerald-400">Project Manager</strong> otomatis memiliki akses penuh ke
              proyek ini tanpa perlu ditambahkan manual.
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[700px] text-[12.5px]">
                <thead>
                  <tr className="bg-[#081424] border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                    <th className="py-3 px-4">Anggota Proyek</th>
                    <th className="py-3 px-4">Role Akun</th>
                    <th className="py-3 px-4">Hak Akses di Proyek Ini</th>
                    <th className="py-3 px-4 text-right w-20">Hapus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#152842]">
                  {selectedProjectMembers.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-10 text-center text-slate-400">
                        Belum ada anggota non-admin yang ditugaskan khusus ke proyek ini.
                      </td>
                    </tr>
                  ) : (
                    selectedProjectMembers.map(({ member, profile }) => {
                      if (!profile) return null;
                      return (
                        <tr key={member.id} className="hover:bg-[#102038] transition-colors">
                          <td className="py-3 px-4">
                            <div className="font-medium text-white">
                              {profile.fullName || profile.email}
                            </div>
                            <div className="text-[11px] text-slate-400">{profile.email}</div>
                          </td>
                          <td className="py-3 px-4">
                            <span className={`font-medium ${ROLE_META[profile.role].tone}`}>
                              {ROLE_META[profile.role].label}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            {canManageUsers ? (
                              <select
                                value={member.memberRole}
                                onChange={(e) =>
                                  void handleUpdateMemberRole(
                                    member.projectId,
                                    member.userId,
                                    e.target.value as ProjectMemberRole,
                                  )
                                }
                                className="h-8 rounded-md bg-[#081322] border border-[#1E3552] px-2.5 text-xs text-white focus:outline-none focus:border-[#E8831A]"
                              >
                                {MEMBER_ROLE_KEYS.map((mr) => (
                                  <option key={mr} value={mr}>
                                    {MEMBER_ROLE_LABELS[mr]}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="text-slate-300">
                                {MEMBER_ROLE_LABELS[member.memberRole]}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {canManageUsers && (
                              <button
                                type="button"
                                onClick={() =>
                                  setRemoveMemberTarget({
                                    projectId: member.projectId,
                                    projectName: selectedProject?.nama ?? 'proyek',
                                    userId: member.userId,
                                    userName: profile.fullName || profile.email,
                                  })
                                }
                                className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                                aria-label={`Hapus ${profile.fullName}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DAFTARKAN PENGGUNA BARU */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Daftarkan Pengguna Baru"
        subtitle="Sesi admin Anda tetap aktif selama proses pendaftaran."
        maxWidth="max-w-xl"
      >
        {lastCreatedInfo ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2 text-sm text-emerald-100">
              <div className="font-semibold text-emerald-300">
                Akun berhasil didaftarkan
              </div>
              <div className="text-xs space-y-1 text-slate-200">
                <div>
                  Nama: <strong>{lastCreatedInfo.fullName}</strong>
                </div>
                <div>
                  Email: <strong className="font-mono">{lastCreatedInfo.email}</strong>
                </div>
                <div>
                  Role: <strong>{ROLE_META[lastCreatedInfo.role].label}</strong>
                </div>
              </div>
              <p className="text-[11.5px] text-amber-200/95 pt-1 border-t border-emerald-500/20">
                {lastCreatedInfo.emailConfirmed
                  ? 'Akun sudah aktif dan dapat langsung dipakai untuk login.'
                  : 'Supabase memerlukan konfirmasi email. Minta pengguna klik tautan di email mereka atau aktifkan langsung lewat Supabase Dashboard → Authentication → Users.'}
              </p>
            </div>
            <div className="flex justify-between items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void handleCopyText(
                    `Email Login: ${lastCreatedInfo.email}\nRole: ${ROLE_META[lastCreatedInfo.role].label}\nPortal: ${window.location.origin}`,
                    'creds',
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#243E61] bg-[#081322] text-xs text-slate-200 hover:border-amber-400 cursor-pointer"
              >
                {copiedCreds ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCreds ? 'Info Disalin' : 'Salin Info Login'}
              </button>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer"
              >
                Selesai
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleCreateUser(e)} className="space-y-4">
            {createError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                {createError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">
                  Nama Lengkap
                </label>
                <input
                  required
                  type="text"
                  value={createForm.fullName}
                  onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })}
                  placeholder="Budi Santoso"
                  className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">
                  Alamat Email
                </label>
                <input
                  required
                  type="email"
                  value={createForm.email}
                  onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                  placeholder="budi@perusahaan.com"
                  className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-slate-200">
                  Kata Sandi Sementara (Min. 8 karakter)
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setCreateForm({ ...createForm, password: generateSecurePassword(12) })
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-400 hover:text-amber-300 cursor-pointer"
                >
                  <KeyRound className="w-3 h-3" /> Buat Acak
                </button>
              </div>
              <div className="relative">
                <input
                  required
                  minLength={8}
                  type={showCreatePassword ? 'text' : 'password'}
                  value={createForm.password}
                  onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                  className="w-full h-10 pl-3 pr-10 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono text-white focus:outline-none focus:border-[#E8831A]"
                />
                <button
                  type="button"
                  onClick={() => setShowCreatePassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                  aria-label="Tampilkan sandi"
                >
                  {showCreatePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">
                  Role Akun
                </label>
                <select
                  value={createForm.role}
                  onChange={(e) =>
                    setCreateForm({ ...createForm, role: e.target.value as AppUserRole })
                  }
                  className="w-full h-10 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
                >
                  {ROLE_KEYS.map((rk) => (
                    <option key={rk} value={rk}>
                      {ROLE_META[rk].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">Jabatan</label>
                <input
                  type="text"
                  value={createForm.jabatan}
                  onChange={(e) => setCreateForm({ ...createForm, jabatan: e.target.value })}
                  placeholder="Site Engineer"
                  className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">
                  No. Telepon
                </label>
                <input
                  type="text"
                  value={createForm.phone}
                  onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                  placeholder="0812..."
                  className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
                />
              </div>
            </div>

            {!isAdminRole(createForm.role) && projects.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-[#152842]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-200">
                    Tugaskan ke Proyek Awal
                  </label>
                  <select
                    value={createForm.projectMemberRole}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        projectMemberRole: e.target.value as ProjectMemberRole,
                      })
                    }
                    className="h-8 px-2 rounded bg-[#081322] border border-[#1E3552] text-xs text-white"
                  >
                    {MEMBER_ROLE_KEYS.map((mr) => (
                      <option key={mr} value={mr}>
                        {MEMBER_ROLE_LABELS[mr]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1.5 rounded-lg bg-[#081322] border border-[#1E3552] p-2.5">
                  {projects.map((p) => {
                    const checked = createForm.projectIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer py-1 px-1.5 rounded hover:bg-[#102038]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setCreateForm((prev) => ({
                              ...prev,
                              projectIds: e.target.checked
                                ? [...prev.projectIds, p.id]
                                : prev.projectIds.filter((id) => id !== p.id),
                            }));
                          }}
                          className="accent-amber-500"
                        />
                        <span className="font-mono text-amber-400">{p.kode}</span>
                        <span className="truncate">{p.nama}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#152842]">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] disabled:opacity-50 cursor-pointer"
              >
                {creating ? 'Mendaftarkan...' : 'Daftarkan Akun'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL EDIT PROFIL & ROLE */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Edit Profil & Role Pengguna"
        subtitle={editTarget?.email}
      >
        <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Nama Lengkap</label>
            <input
              required
              type="text"
              value={editForm.fullName}
              onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Jabatan</label>
              <input
                type="text"
                value={editForm.jabatan}
                onChange={(e) => setEditForm({ ...editForm, jabatan: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">No. Telepon</label>
              <input
                type="text"
                value={editForm.phone}
                onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Role Akun</label>
            <select
              value={editForm.role}
              onChange={(e) => setEditForm({ ...editForm, role: e.target.value as AppUserRole })}
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
            >
              {ROLE_KEYS.map((rk) => (
                <option key={rk} value={rk}>
                  {ROLE_META[rk].label} — {ROLE_META[rk].desc}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#152842]">
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] disabled:opacity-50 cursor-pointer"
            >
              {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL ATUR AKSES PROYEK */}
      <Modal
        open={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title="Atur Akses Proyek"
        subtitle={assignTarget ? `${assignTarget.fullName} (${assignTarget.email})` : undefined}
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          {projects.length === 0 ? (
            <p className="text-xs text-slate-400">Belum ada proyek yang dibuat.</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {projects.map((p) => {
                const selectedRole = assignDraft[p.id];
                const enabled = Boolean(selectedRole);
                return (
                  <div
                    key={p.id}
                    className={`flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg border ${
                      enabled
                        ? 'bg-[#102038] border-amber-500/40'
                        : 'bg-[#081322] border-[#1E3552]'
                    }`}
                  >
                    <label className="flex items-center gap-2.5 text-xs text-white cursor-pointer flex-1 min-w-0">
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={(e) => {
                          setAssignDraft((prev) => {
                            const next = { ...prev };
                            if (e.target.checked) next[p.id] = 'editor';
                            else delete next[p.id];
                            return next;
                          });
                        }}
                        className="accent-amber-500"
                      />
                      <div className="min-w-0">
                        <div className="font-mono text-[11px] text-amber-400">{p.kode}</div>
                        <div className="truncate font-medium">{p.nama}</div>
                      </div>
                    </label>
                    {enabled && (
                      <select
                        value={selectedRole}
                        onChange={(e) =>
                          setAssignDraft((prev) => ({
                            ...prev,
                            [p.id]: e.target.value as ProjectMemberRole,
                          }))
                        }
                        className="h-8 px-2 rounded bg-[#081322] border border-[#243E61] text-xs text-white"
                      >
                        {MEMBER_ROLE_KEYS.map((mr) => (
                          <option key={mr} value={mr}>
                            {mr === 'manager' ? 'Manager' : mr === 'editor' ? 'Editor' : 'Viewer'}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-[#152842]">
            <button
              type="button"
              onClick={() => setAssignTarget(null)}
              className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={savingAssign}
              onClick={() => void handleSaveAssign()}
              className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] disabled:opacity-50 cursor-pointer"
            >
              {savingAssign ? 'Menyimpan...' : 'Simpan Akses Proyek'}
            </button>
          </div>
        </div>
      </Modal>

      {/* MODAL ATUR IZIN HALAMAN */}
      <Modal
        open={Boolean(pagesTarget)}
        onClose={() => setPagesTarget(null)}
        title="Atur Halaman yang Dapat Diakses"
        subtitle={
          pagesTarget
            ? `${pagesTarget.fullName || pagesTarget.email} · ${ROLE_META[pagesTarget.role].label}`
            : undefined
        }
        maxWidth="max-w-2xl"
      >
        {pagesTarget && (
          <div className="space-y-4">
            {/* Ringkasan & Preset Cepat */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#152842]">
              <div className="text-xs text-slate-300">
                <span className="font-mono font-bold text-amber-400 tabular-nums">
                  {pagesDraft.length}
                </span>{' '}
                dari {ALL_NAV_ROUTES.length} halaman diizinkan
                <span className="ml-2 text-slate-400">
                  ({pagesUseDefault ? 'Ikuti bawaan role' : 'Pengaturan kustom'})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPagesUseDefault(true);
                    setPagesDraft([...DEFAULT_ROLE_ROUTES[pagesTarget.role]]);
                  }}
                  className="px-2.5 py-1 rounded-md border border-[#243E61] bg-[#081322] text-[11px] font-medium text-slate-200 hover:border-amber-400 hover:text-amber-300 cursor-pointer whitespace-nowrap"
                >
                  Bawaan Role
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPagesUseDefault(false);
                    setPagesDraft([...ALL_NAV_ROUTES]);
                  }}
                  className="px-2.5 py-1 rounded-md border border-[#243E61] bg-[#081322] text-[11px] font-medium text-emerald-300 hover:border-emerald-400 cursor-pointer whitespace-nowrap"
                >
                  Pilih Semua
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPagesUseDefault(false);
                    setPagesDraft(
                      pagesTarget.role === 'super_admin' ? ['dashboard', 'users'] : ['dashboard'],
                    );
                  }}
                  className="px-2.5 py-1 rounded-md border border-[#243E61] bg-[#081322] text-[11px] font-medium text-slate-300 hover:border-slate-400 cursor-pointer whitespace-nowrap"
                >
                  Minimal
                </button>
              </div>
            </div>

            {/* Template role cepat */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-slate-400 mr-1">Salin Template:</span>
              {(['estimator', 'finance', 'site_engineer', 'viewer'] as AppUserRole[]).map((rk) => (
                <button
                  key={rk}
                  type="button"
                  onClick={() => {
                    setPagesUseDefault(false);
                    const base = [...DEFAULT_ROLE_ROUTES[rk]];
                    if (pagesTarget.role === 'super_admin' && !base.includes('users')) {
                      base.push('users');
                    }
                    setPagesDraft(base);
                  }}
                  className="px-2 py-1 rounded border border-[#1E3552] bg-[#091526] text-slate-300 hover:text-white hover:border-[#2E527D] cursor-pointer whitespace-nowrap"
                >
                  {ROLE_META[rk].label}
                </button>
              ))}
            </div>

            {/* Daftar Checkbox per Grup */}
            <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1">
              {ROUTE_GROUPS.map((group) => {
                const items = ALL_ROUTE_PERMISSIONS.filter((r) => r.group === group);
                const selectedCount = items.filter((r) => pagesDraft.includes(r.id)).length;
                const allSelected = selectedCount === items.length;
                return (
                  <div
                    key={group}
                    className="rounded-lg bg-[#081322] border border-[#1B2F4A] overflow-hidden"
                  >
                    <div className="flex items-center justify-between px-3 py-2 bg-[#0B192C] border-b border-[#162942]">
                      <div className="text-xs font-semibold text-white">
                        {group}{' '}
                        <span className="font-mono text-[11px] font-normal text-slate-400 ml-1">
                          ({selectedCount}/{items.length})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleGroupRoutes(group)}
                        className="text-[11px] font-medium text-amber-400 hover:text-amber-300 cursor-pointer"
                      >
                        {allSelected ? 'Hapus Grup' : 'Pilih Grup'}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-2.5">
                      {items.map((r) => {
                        const checked = pagesDraft.includes(r.id);
                        const locked = pagesTarget.role === 'super_admin' && r.id === 'users';
                        return (
                          <label
                            key={r.id}
                            className={`flex items-start gap-2.5 p-2 rounded-md border transition-colors ${
                              locked
                                ? 'bg-[#102038] border-emerald-500/35 cursor-not-allowed'
                                : checked
                                ? 'bg-[#102038] border-amber-500/35 cursor-pointer'
                                : 'bg-[#07111E] border-[#152842] hover:border-[#243E61] cursor-pointer'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={locked}
                              onChange={() => toggleRouteInDraft(r.id)}
                              className="mt-0.5 accent-amber-500 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-white flex items-center gap-1.5">
                                <span>{r.label}</span>
                                {locked && <Lock className="w-3 h-3 text-emerald-400" />}
                              </div>
                              <div className="text-[10.5px] text-slate-400 leading-snug mt-0.5">
                                {r.description}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Petunjuk SQL bila kolom allowed_routes belum ada di DB */}
            {pagesColumnMissing && isSupabaseConfigured && (
              <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 space-y-2 text-[11.5px] text-amber-100">
                <div>
                  Agar izin halaman tersinkron otomatis ke semua perangkat pengguna, jalankan sekali
                  perintah SQL ini di <strong>Supabase SQL Editor</strong>:
                </div>
                <div className="relative rounded bg-[#060E1B] border border-[#1E3552] p-2 font-mono text-[11px] text-amber-200 overflow-x-auto">
                  <pre className="whitespace-pre-wrap pr-16">
                    ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS allowed_routes TEXT[];
                  </pre>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard
                        .writeText(
                          'ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS allowed_routes TEXT[];',
                        )
                        .then(() => {
                          setCopiedPagesSql(true);
                          window.setTimeout(() => setCopiedPagesSql(false), 1800);
                        })
                        .catch(() => undefined);
                    }}
                    className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 px-2 py-1 rounded bg-[#10223A] border border-[#243E61] text-[10.5px] text-slate-200 hover:text-amber-300 cursor-pointer"
                  >
                    {copiedPagesSql ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    {copiedPagesSql ? 'Disalin' : 'Salin'}
                  </button>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#152842]">
              <button
                type="button"
                onClick={() => setPagesTarget(null)}
                className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingPages || pagesDraft.length === 0}
                onClick={() => void handleSavePages()}
                className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] disabled:opacity-50 cursor-pointer"
              >
                {savingPages ? 'Menyimpan...' : 'Simpan Izin Halaman'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(removeMemberTarget)}
        itemName={
          removeMemberTarget
            ? `${removeMemberTarget.userName} dari proyek ${removeMemberTarget.projectName}`
            : ''
        }
        onCancel={() => setRemoveMemberTarget(null)}
        onConfirm={() => void handleConfirmRemoveMember()}
      />
    </div>
  );
}
