/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Lock } from 'lucide-react';
import { AppShell } from './components/AppShell';
import { DashboardView } from './components/DashboardView';
import { LoginPage } from './components/LoginPage';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import {
  createRecordId,
  dbSync,
  fetchAllWorkspaceData,
  isUuid,
} from './lib/supabaseSync';
import { ToastContainer } from './components/Toast';
import { DocumentsView, FinanceView } from './components/modules/FinanceDocsViews';
import {
  EquipmentView,
  MaterialsView,
  ProcurementView,
  VendorsView,
} from './components/modules/LogisticsViews';
import {
  ProgressView,
  ScheduleView,
  TasksView,
} from './components/modules/OperationsViews';
import { ProjectsView } from './components/modules/ProjectsView';
import {
  AhspView,
  BackupVolumeView,
  BoqView,
  RabView,
} from './components/modules/RabBoqViews';
import {
  AttendanceView,
  ManpowerView,
  PayrollView,
} from './components/modules/WorkforceViews';
import { UsersView } from './components/modules/UsersView';
import {
  CURRENT_USER,
  FIELD_ACTIVITIES,
  INITIAL_AHSP_ITEMS,
  INITIAL_BACKUP_VOLUMES,
  INITIAL_BOQ_ITEMS,
  INITIAL_DOCUMENTS,
  INITIAL_EQUIPMENT,
  INITIAL_FINANCE,
  INITIAL_MATERIALS,
  INITIAL_MILESTONES,
  INITIAL_PRICE_DATABASE,
  INITIAL_PROCUREMENT,
  INITIAL_PROGRESS_REPORTS,
  INITIAL_PROJECTS,
  INITIAL_RAB_ITEMS,
  INITIAL_TASKS,
  INITIAL_VENDORS,
  INITIAL_WORKERS,
  UPCOMING_DEADLINES,
} from './data/mockData';
import {
  AhspItem,
  AppUserRole,
  AttendanceLog,
  AttendanceState,
  BackupVolumeItem,
  BoqItem,
  DEFAULT_WORK_CATEGORIES,
  DeadlineItem,
  DocumentItem,
  EquipmentItem,
  FieldActivityItem,
  FinanceEntry,
  MaterialItem,
  NavRoute,
  PriceDatabaseItem,
  ProcurementOrder,
  ProgressReport,
  Project,
  ProjectMemberRole,
  ProjectTask,
  RabItem,
  ScheduleMilestone,
  ToastMessage,
  UserProfile,
  Vendor,
  WorkCategory,
  Worker,
} from './types';
import { buildUserProfileFromEmail } from './utils/format';
import {
  buildActiveNotifications,
  loadEventNotifications,
  loadProjectMaterialRequestsFromStorage,
  loadReadNotificationIds,
  MATERIAL_REQUESTS_UPDATED_EVENT,
  saveEventNotifications,
  saveReadNotificationIds,
  StoredEventNotification,
} from './utils/notifications';
import {
  getMonthKey,
  getTodayIsoWib,
  mergeWorkerWageConfig,
  removeWorkerWageConfig,
  saveWorkerWageConfig,
} from './utils/workforce';
import {
  ROLE_LABELS,
  getEffectiveAllowedRoutes,
  loadLocalRoutePermissionsMap,
} from './utils/permissions';

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile>(CURRENT_USER);
  const [currentUserRole, setCurrentUserRole] = useState<AppUserRole | null>(null);
  const [currentUserAllowedRoutes, setCurrentUserAllowedRoutes] = useState<NavRoute[] | null>(null);
  const [projectMemberRoles, setProjectMemberRoles] = useState<Record<string, ProjectMemberRole>>({});
  const [activeRoute, setActiveRoute] = useState<NavRoute>('dashboard');

  const [projects, setProjects] = useState<Project[]>(INITIAL_PROJECTS);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem('kas_active_project_id_v1');
    } catch {
      return null;
    }
  });
  const [deadlines, setDeadlines] = useState<DeadlineItem[]>(UPCOMING_DEADLINES);
  const [activities, setActivities] = useState<FieldActivityItem[]>(FIELD_ACTIVITIES);
  const [rabItems, setRabItems] = useState<RabItem[]>(INITIAL_RAB_ITEMS);
  const [boqItems, setBoqItems] = useState<BoqItem[]>(INITIAL_BOQ_ITEMS);
  const [ahspItems, setAhspItems] = useState<AhspItem[]>(INITIAL_AHSP_ITEMS);
  const [backupVolumes, setBackupVolumes] = useState<BackupVolumeItem[]>(INITIAL_BACKUP_VOLUMES);
  const [milestones, setMilestones] = useState<ScheduleMilestone[]>(INITIAL_MILESTONES);
  const [tasks, setTasks] = useState<ProjectTask[]>(INITIAL_TASKS);
  const [progressReports, setProgressReports] = useState<ProgressReport[]>(INITIAL_PROGRESS_REPORTS);
  const [workers, setWorkers] = useState<Worker[]>(INITIAL_WORKERS);
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceLog[]>(() => {
    if (isSupabaseConfigured) return [];
    try {
      const saved = window.localStorage.getItem('kas_attendance_logs_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed as AttendanceLog[];
      }
    } catch {
      // Abaikan error localStorage
    }
    return [];
  });
  const [materials, setMaterials] = useState<MaterialItem[]>(INITIAL_MATERIALS);
  const [equipment, setEquipment] = useState<EquipmentItem[]>(INITIAL_EQUIPMENT);
  const [procurement, setProcurement] = useState<ProcurementOrder[]>(INITIAL_PROCUREMENT);
  const [vendors, setVendors] = useState<Vendor[]>(INITIAL_VENDORS);
  const [finance, setFinance] = useState<FinanceEntry[]>(INITIAL_FINANCE);
  const [documents, setDocuments] = useState<DocumentItem[]>(INITIAL_DOCUMENTS);
  const [priceDatabase, setPriceDatabase] = useState<PriceDatabaseItem[]>(() => {
    try {
      const savedSource = window.localStorage.getItem('kas_price_db_source_v1');
      if (savedSource === 'Contoh Database') {
        window.localStorage.removeItem('kas_price_db_v1');
        window.localStorage.removeItem('kas_price_db_source_v1');
        return INITIAL_PRICE_DATABASE;
      }
      const saved = window.localStorage.getItem('kas_price_db_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed as PriceDatabaseItem[];
      }
    } catch {
      // Abaikan kegagalan membaca localStorage
    }
    return INITIAL_PRICE_DATABASE;
  });
  const [priceDbSource, setPriceDbSource] = useState<string | null>(() => {
    try {
      const saved = window.localStorage.getItem('kas_price_db_source_v1');
      if (saved === 'Contoh Database') return null;
      if (saved !== null) return saved || null;
    } catch {
      // Abaikan kegagalan membaca localStorage
    }
    return null;
  });
  const [customCategories, setCustomCategories] = useState<WorkCategory[]>(() => {
    try {
      const saved = window.localStorage.getItem('kas_custom_categories_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((c): c is string => typeof c === 'string' && c.trim().length > 0);
        }
      }
    } catch {
      // Abaikan kegagalan membaca localStorage
    }
    return [];
  });
  const [notifSyncTick, setNotifSyncTick] = useState(0);
  const [readNotifIds, setReadNotifIds] = useState<string[]>([]);
  const [eventNotifications, setEventNotifications] = useState<StoredEventNotification[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((title: string, type: ToastMessage['type'] = 'success') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, title, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const workCategories = useMemo<WorkCategory[]>(() => {
    const seen = new Set<string>();
    const list: WorkCategory[] = [];
    const pushUnique = (raw: string | undefined | null) => {
      const cleaned = raw?.trim();
      if (!cleaned) return;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(cleaned);
    };

    for (const def of DEFAULT_WORK_CATEGORIES) pushUnique(def);
    for (const c of customCategories) pushUnique(c);
    for (const it of rabItems) pushUnique(it.kategori);
    for (const it of boqItems) pushUnique(it.kategori);
    for (const it of ahspItems) pushUnique(it.kategori);
    for (const it of backupVolumes) pushUnique(it.kategori);
    for (const it of priceDatabase) pushUnique(it.kategori);
    for (const it of milestones) pushUnique(it.kategori);
    for (const it of tasks) pushUnique(it.kategori);
    for (const it of materials) pushUnique(it.kategori);
    for (const it of procurement) pushUnique(it.kategori);
    for (const it of finance) {
      if (it.kategori !== 'Termin' && it.kategori !== 'Operasional') pushUnique(it.kategori);
    }

    return list;
  }, [
    customCategories,
    rabItems,
    boqItems,
    ahspItems,
    backupVolumes,
    priceDatabase,
    milestones,
    tasks,
    materials,
    procurement,
    finance,
  ]);

  const handleAddCategory = useCallback(
    (rawName: string): WorkCategory | null => {
      const effectiveRoleNow: AppUserRole | null = !isSupabaseConfigured
        ? currentUserRole ?? 'super_admin'
        : currentUserRole;
      if (isSupabaseConfigured && (!effectiveRoleNow || effectiveRoleNow === 'viewer')) {
        notify('Mode Lihat Saja: akun Anda tidak dapat menambah kategori baru.', 'warning');
        return null;
      }
      const cleaned = rawName.trim();
      if (!cleaned) return null;
      const existing = workCategories.find((c) => c.toLowerCase() === cleaned.toLowerCase());
      if (existing) {
        notify(`Kategori "${existing}" sudah ada.`, 'info');
        return existing;
      }
      setCustomCategories((prev) => {
        const next = [...prev, cleaned];
        try {
          window.localStorage.setItem('kas_custom_categories_v1', JSON.stringify(next));
        } catch {
          // Abaikan kegagalan menyimpan localStorage
        }
        return next;
      });
      notify(`Kategori baru "${cleaned}" ditambahkan.`);
      return cleaned;
    },
    [currentUserRole, workCategories, notify],
  );

  const persistPriceDb = useCallback(
    (nextItems: PriceDatabaseItem[], nextSource: string | null) => {
      if (isSupabaseConfigured && authUserId) return;
      try {
        window.localStorage.setItem('kas_price_db_v1', JSON.stringify(nextItems));
        window.localStorage.setItem('kas_price_db_source_v1', nextSource ?? '');
      } catch {
        notify(
          'Database terlalu besar untuk penyimpanan browser lokal. Data tetap aktif selama tab ini terbuka.',
          'warning',
        );
      }
    },
    [notify, authUserId],
  );

  const runRemote = useCallback(
    (task: Promise<unknown> | undefined, label: string) => {
      if (!task) return;
      task.catch((err: unknown) => {
        const msg =
          err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
            ? (err as { message: string }).message
            : '';
        const detail = msg ? ` (${msg.slice(0, 90)})` : '';
        notify(`Gagal menyinkronkan ${label} ke Supabase${detail}.`, 'warning');
      });
    },
    [notify],
  );

  const resetAllWorkspaceData = useCallback(() => {
    setProjects([]);
    setDeadlines([]);
    setActivities([]);
    setRabItems([]);
    setBoqItems([]);
    setAhspItems([]);
    setBackupVolumes([]);
    setMilestones([]);
    setTasks([]);
    setProgressReports([]);
    setWorkers([]);
    setAttendanceLogs([]);
    setMaterials([]);
    setEquipment([]);
    setProcurement([]);
    setVendors([]);
    setFinance([]);
    setDocuments([]);
    if (isSupabaseConfigured) {
      setPriceDatabase([]);
      setPriceDbSource(null);
    }
  }, []);

  const readCachedUserAccess = useCallback((userId?: string | null) => {
    if (!userId) return null;
    try {
      const raw = window.localStorage.getItem(`kas_user_access_cache_v1:${userId}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as {
        role?: AppUserRole | null;
        fullName?: string | null;
        jabatan?: string | null;
      };
      if (!parsed || !parsed.role) return null;
      return {
        role: parsed.role,
        fullName: parsed.fullName ?? null,
        jabatan: parsed.jabatan ?? null,
      };
    } catch {
      return null;
    }
  }, []);

  const writeCachedUserAccess = useCallback(
    (
      userId: string | null,
      data: { role: AppUserRole | null; fullName: string | null; jabatan: string | null },
    ) => {
      if (!userId || !data.role) return;
      try {
        window.localStorage.setItem(
          `kas_user_access_cache_v1:${userId}`,
          JSON.stringify(data),
        );
      } catch {
        // ignore quota errors
      }
    },
    [],
  );

  const applyAccessToProfile = useCallback(
    (access: { role: AppUserRole | null; fullName: string | null; jabatan: string | null }) => {
      if (access.role) {
        setCurrentUserRole(access.role);
        setCurrentUser((prev) => {
          const displayName = access.fullName || prev.nama;
          const parts = displayName.trim().split(/\s+/).filter(Boolean);
          const initials =
            parts.length >= 2
              ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
              : parts.length === 1
                ? parts[0].slice(0, 2).toUpperCase()
                : prev.inisial;
          const roleLabel = ROLE_LABELS[access.role as AppUserRole] ?? 'Staf Proyek';
          const jabatanLabel =
            access.role === 'viewer'
              ? ROLE_LABELS.viewer
              : access.jabatan || roleLabel;
          return {
            ...prev,
            nama: displayName,
            inisial: initials,
            jabatan: jabatanLabel,
            departemen: roleLabel,
          };
        });
      } else {
        setCurrentUser((prev) =>
          prev.jabatan === 'Memuat...' || prev.jabatan === 'Memuat peran...'
            ? { ...prev, jabatan: 'Pengguna', departemen: 'Akun Terdaftar' }
            : prev,
        );
      }
    },
    [],
  );

  const loadWorkspaceFromSupabase = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return;

    // 1. Jalur cepat: ambil peran & hak akses user langsung tanpa menunggu 19+ tabel proyek
    const accessPromise = dbSync
      .fetchCurrentUserAccess(authUserId)
      .then((access) => {
        if (access.role) {
          writeCachedUserAccess(authUserId, {
            role: access.role,
            fullName: access.fullName,
            jabatan: access.jabatan,
          });
        }
        applyAccessToProfile(access);
        setCurrentUserAllowedRoutes(access.allowedRoutes);
        setProjectMemberRoles(access.projectMemberRoles);
      })
      .catch(() => {
        applyAccessToProfile({ role: null, fullName: null, jabatan: null });
      });

    // 2. Jalur data: muat seluruh tabel proyek secara paralel
    const dataPromise = fetchAllWorkspaceData()
      .then((data) => {
        setProjects(data.projects);
        setRabItems(data.rabItems);
        setPriceDatabase(data.priceDatabase);
        setPriceDbSource(data.priceDbSource);
        setBoqItems(data.boqItems);
        setAhspItems(data.ahspItems);
        setBackupVolumes(data.backupVolumes);
        setMilestones(data.milestones);
        setTasks(data.tasks);
        setProgressReports(data.progressReports);
        setDeadlines(data.deadlines);
        setActivities(data.activities);
        setWorkers(data.workers.map(mergeWorkerWageConfig));
        setAttendanceLogs(data.attendanceLogs);
        setMaterials(data.materials);
        setEquipment(data.equipment);
        setProcurement(data.procurement);
        setVendors(data.vendors);
        setFinance(data.finance);
        setDocuments(data.documents);

        if (data.failedTables.length > 0) {
          notify(
            `Sebagian tabel belum siap di Supabase (${data.failedTables.length}). Pastikan supabase/schema.sql terbaru sudah dijalankan.`,
            'warning',
          );
        }
      })
      .catch(() => {
        notify('Gagal memuat data awal dari Supabase.', 'warning');
      });

    await Promise.all([accessPromise, dataPromise]);
  }, [notify, authUserId, applyAccessToProfile, writeCachedUserAccess]);

  const activeProject = useMemo(() => {
    if (projects.length === 0) return undefined;
    if (selectedProjectId) {
      const found = projects.find((p) => p.id === selectedProjectId);
      if (found) return found;
    }
    return projects[0];
  }, [projects, selectedProjectId]);

  const activeProjectId = activeProject?.id ?? null;

  const handleSelectProject = useCallback(
    (projectId: string) => {
      setSelectedProjectId(projectId);
      try {
        window.localStorage.setItem('kas_active_project_id_v1', projectId);
      } catch {
        // Abaikan kegagalan localStorage
      }
      const picked = projects.find((p) => p.id === projectId);
      if (picked) {
        notify(`Proyek aktif: ${picked.nama}`, 'info');
      }
    },
    [projects, notify],
  );

  // Cocokkan item ke proyek aktif; data lama tanpa project_id tetap tampil di proyek pertama agar tidak hilang
  const matchesActiveProject = useCallback(
    (item: { projectId?: string | null }) => {
      if (!activeProjectId) return true;
      if (item.projectId === activeProjectId) return true;
      if (!item.projectId && activeProjectId === projects[0]?.id) return true;
      return false;
    },
    [activeProjectId, projects],
  );

  const activeRabItems = useMemo(() => rabItems.filter(matchesActiveProject), [rabItems, matchesActiveProject]);
  const activeBoqItems = useMemo(() => boqItems.filter(matchesActiveProject), [boqItems, matchesActiveProject]);
  const activeBackupVolumes = useMemo(() => backupVolumes.filter(matchesActiveProject), [backupVolumes, matchesActiveProject]);
  const activeMilestones = useMemo(() => milestones.filter(matchesActiveProject), [milestones, matchesActiveProject]);
  const activeTasks = useMemo(() => tasks.filter(matchesActiveProject), [tasks, matchesActiveProject]);
  const activeProgressReports = useMemo(() => progressReports.filter(matchesActiveProject), [progressReports, matchesActiveProject]);
  const activeWorkers = useMemo(() => workers.filter(matchesActiveProject), [workers, matchesActiveProject]);
  const activeWorkerIdSet = useMemo(() => new Set(activeWorkers.map((w) => w.id)), [activeWorkers]);
  const activeAttendanceLogs = useMemo(
    () => attendanceLogs.filter((l) => activeWorkerIdSet.has(l.manpowerId)),
    [attendanceLogs, activeWorkerIdSet],
  );
  const activeMaterials = useMemo(() => materials.filter(matchesActiveProject), [materials, matchesActiveProject]);
  const activeEquipment = useMemo(() => equipment.filter(matchesActiveProject), [equipment, matchesActiveProject]);
  const activeProcurement = useMemo(() => procurement.filter(matchesActiveProject), [procurement, matchesActiveProject]);
  const activeFinance = useMemo(() => finance.filter(matchesActiveProject), [finance, matchesActiveProject]);
  const activeDocuments = useMemo(() => documents.filter(matchesActiveProject), [documents, matchesActiveProject]);
  const activeDeadlines = useMemo(() => deadlines.filter(matchesActiveProject), [deadlines, matchesActiveProject]);
  const activeActivities = useMemo(() => activities.filter(matchesActiveProject), [activities, matchesActiveProject]);

  const notifUserKey = authUserId ?? currentUser.email ?? 'local';

  useEffect(() => {
    setReadNotifIds(loadReadNotificationIds(notifUserKey));
  }, [notifUserKey]);

  useEffect(() => {
    setEventNotifications(loadEventNotifications(activeProjectId));
  }, [activeProjectId]);

  useEffect(() => {
    const onUpdated = () => setNotifSyncTick((t) => t + 1);
    window.addEventListener(MATERIAL_REQUESTS_UPDATED_EVENT, onUpdated);
    window.addEventListener('storage', onUpdated);
    return () => {
      window.removeEventListener(MATERIAL_REQUESTS_UPDATED_EVENT, onUpdated);
      window.removeEventListener('storage', onUpdated);
    };
  }, []);

  const pushBellNotification = useCallback(
    (
      judul: string,
      pesan: string,
      targetRoute: NavRoute,
      level: StoredEventNotification['level'] = 'info',
    ) => {
      const entry: StoredEventNotification = {
        id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        judul,
        pesan,
        createdAt: new Date().toISOString(),
        targetRoute,
        level,
      };
      setEventNotifications((prev) => {
        const next = [entry, ...prev].slice(0, 25);
        saveEventNotifications(activeProjectId, next);
        return next;
      });
    },
    [activeProjectId],
  );

  const handleMarkNotificationRead = useCallback(
    (id: string) => {
      setReadNotifIds((prev) => {
        if (prev.includes(id)) return prev;
        const next = [...prev, id];
        saveReadNotificationIds(notifUserKey, next);
        return next;
      });
    },
    [notifUserKey],
  );

  const activeMaterialRequests = useMemo(() => {
    void notifSyncTick;
    return loadProjectMaterialRequestsFromStorage(activeProjectId);
  }, [activeProjectId, notifSyncTick]);

  const ensureEntityId = <T extends { id: string }>(item: T, prefix: string): T => {
    if (isSupabaseConfigured && authUserId && !isUuid(item.id)) {
      return { ...item, id: createRecordId(prefix) };
    }
    return item;
  };

  const effectiveRole: AppUserRole | null = !isSupabaseConfigured
    ? currentUserRole ?? 'super_admin'
    : currentUserRole;
  const isGlobalAdmin =
    effectiveRole === 'super_admin' || effectiveRole === 'project_manager';
  const activeProjectMemberRole = activeProjectId
    ? projectMemberRoles[activeProjectId] ?? null
    : null;
  const canCreateProject = !isSupabaseConfigured || isGlobalAdmin;
  const canDeleteProject = !isSupabaseConfigured || isGlobalAdmin;
  const canEditProjectById = useCallback(
    (projectId: string) => {
      if (!isSupabaseConfigured) return true;
      if (isGlobalAdmin) return true;
      if (!effectiveRole || effectiveRole === 'viewer') return false;
      const mRole = projectMemberRoles[projectId];
      return mRole === 'manager' || mRole === 'editor';
    },
    [effectiveRole, isGlobalAdmin, projectMemberRoles],
  );
  const canEditActiveProject =
    !isSupabaseConfigured ||
    isGlobalAdmin ||
    (effectiveRole !== null &&
      effectiveRole !== 'viewer' &&
      activeProjectMemberRole !== 'viewer');
  const isReadOnly = !canEditActiveProject;

  const guardWrite = useCallback(
    (action = 'mengubah data'): boolean => {
      if (!canEditActiveProject) {
        notify(`Mode Lihat Saja: akun Anda tidak memiliki izin untuk ${action}.`, 'warning');
        return false;
      }
      return true;
    },
    [canEditActiveProject, notify],
  );

  const guardAdminWrite = useCallback(
    (action = 'mengelola proyek'): boolean => {
      if (!canCreateProject) {
        notify(
          `Akses ditolak: hanya Super Admin atau Project Manager yang dapat ${action}.`,
          'warning',
        );
        return false;
      }
      return true;
    },
    [canCreateProject, notify],
  );

  const handleImportRabItems = useCallback(
    (imported: RabItem[], mode: 'replace' | 'append', fileName: string) => {
      if (!guardWrite('mengimpor RAB')) return;
      const normalized = imported.map((item) => ({
        ...ensureEntityId(item, 'RAB'),
        projectId: activeProjectId,
      }));
      setRabItems((prev) => {
        const kept = mode === 'replace' ? prev.filter((it) => !matchesActiveProject(it)) : prev;
        return [...kept, ...normalized];
      });
      if (isSupabaseConfigured && authUserId) {
        runRemote(
          dbSync.bulkInsertRabItems(normalized, mode, activeProjectId, authUserId),
          'impor item RAB',
        );
      }
      notify(
        `${normalized.length} item RAB berhasil ${mode === 'replace' ? 'menggantikan' : 'ditambahkan ke'} ${activeProject?.nama ?? 'daftar'} dari "${fileName}".`,
      );
    },
    [guardWrite, authUserId, activeProjectId, activeProject, matchesActiveProject, runRemote, notify],
  );

  const handleImportPriceDb = useCallback(
    (imported: PriceDatabaseItem[], mode: 'replace' | 'append', fileName: string) => {
      if (!guardWrite('mengimpor database harga')) return;
      const normalized = imported.map((item) => ensureEntityId(item, 'DB'));
      setPriceDatabase((prev) => {
        const next =
          mode === 'replace'
            ? normalized
            : [...prev, ...normalized.map((item, idx) => ({ ...item, nomor: prev.length + idx + 1 }))];
        persistPriceDb(next, fileName);
        return next;
      });
      setPriceDbSource(fileName);
      if (isSupabaseConfigured && authUserId) {
        runRemote(
          dbSync.bulkInsertPriceDatabase(normalized, mode, fileName, authUserId),
          'database harga Excel',
        );
      }
    },
    [guardWrite, persistPriceDb, authUserId, runRemote],
  );

  const handleAddPriceDbItem = useCallback(
    (rawItem: PriceDatabaseItem) => {
      if (!guardWrite('menambah database harga')) return;
      const item = ensureEntityId(rawItem, 'DB');
      setPriceDatabase((prev) => {
        const next = [...prev, item];
        persistPriceDb(next, priceDbSource);
        return next;
      });
      if (isSupabaseConfigured && authUserId) {
        runRemote(
          dbSync.upsertPriceDatabaseItem(item, authUserId, priceDbSource),
          'item database harga',
        );
      }
    },
    [guardWrite, persistPriceDb, priceDbSource, authUserId, runRemote],
  );

  const handleUpdatePriceDbItem = useCallback(
    (id: string, patch: Partial<PriceDatabaseItem>) => {
      if (!guardWrite('mengubah database harga')) return;
      const existing = priceDatabase.find((d) => d.id === id);
      if (!existing) return;
      const merged = { ...existing, ...patch };
      setPriceDatabase((prev) => {
        const next = prev.map((d) => (d.id === id ? merged : d));
        persistPriceDb(next, priceDbSource);
        return next;
      });
      if (isSupabaseConfigured && authUserId) {
        runRemote(
          dbSync.upsertPriceDatabaseItem(merged, authUserId, priceDbSource),
          'perubahan item database harga',
        );
      }
    },
    [guardWrite, priceDatabase, persistPriceDb, priceDbSource, authUserId, runRemote],
  );

  const handleDeletePriceDbItem = useCallback(
    (id: string) => {
      if (!guardWrite('menghapus database harga')) return;
      setPriceDatabase((prev) => {
        const next = prev.filter((d) => d.id !== id);
        persistPriceDb(next, priceDbSource);
        return next;
      });
      if (isSupabaseConfigured && authUserId) {
        runRemote(dbSync.deleteById('price_database_items', id, authUserId), 'penghapusan item database harga');
      }
    },
    [guardWrite, persistPriceDb, priceDbSource, authUserId, runRemote],
  );

  const handleClearPriceDb = useCallback(() => {
    if (!guardWrite('mengosongkan database harga')) return;
    setPriceDatabase([]);
    setPriceDbSource(null);
    persistPriceDb([], null);
    if (isSupabaseConfigured && authUserId) {
      runRemote(dbSync.clearPriceDatabase(authUserId), 'penghapusan database harga');
    }
  }, [guardWrite, persistPriceDb, authUserId, runRemote]);

  const applyAuthenticatedUser = useCallback(
    (email: string, fullName?: string, userId?: string) => {
      const cached = readCachedUserAccess(userId);
      const derived = buildUserProfileFromEmail(email);
      const displayName = cached?.fullName || fullName?.trim() || derived.nama;
      const parts = displayName.trim().split(/\s+/).filter(Boolean);
      const initials =
        parts.length >= 2
          ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
          : parts.length === 1
            ? parts[0].slice(0, 2).toUpperCase()
            : derived.inisial;

      if (cached?.role) {
        setCurrentUserRole(cached.role);
      }

      const cachedRoleLabel = cached?.role ? ROLE_LABELS[cached.role] : null;
      const cachedJabatan = cached?.role
        ? cached.role === 'viewer'
          ? ROLE_LABELS.viewer
          : cached.jabatan || cachedRoleLabel || 'Pengguna'
        : null;

      const nextUser: UserProfile = {
        ...CURRENT_USER,
        nama: displayName,
        inisial: initials,
        email: derived.email,
        jabatan: cachedJabatan ?? (isSupabaseConfigured ? 'Memuat...' : CURRENT_USER.jabatan),
        departemen: cachedRoleLabel ?? (isSupabaseConfigured ? 'Akun Terdaftar' : CURRENT_USER.departemen),
      };
      setCurrentUser((prev) => {
        // Jangan timpa jabatan yang sudah termuat untuk akun yang sama
        if (
          !cachedJabatan &&
          isSupabaseConfigured &&
          prev.email === nextUser.email &&
          prev.jabatan &&
          prev.jabatan !== 'Memuat...' &&
          prev.jabatan !== 'Memuat peran...'
        ) {
          return { ...nextUser, jabatan: prev.jabatan, departemen: prev.departemen };
        }
        return nextUser;
      });
      return nextUser;
    },
    [readCachedUserAccess],
  );

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;

    let active = true;

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active || !session?.user?.email) return;
      const metaName =
        typeof session.user.user_metadata?.full_name === 'string'
          ? session.user.user_metadata.full_name
          : undefined;
      setAuthUserId(session.user.id);
      applyAuthenticatedUser(session.user.email, metaName, session.user.id);
      setIsAuthenticated(true);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (session?.user?.email) {
        if (event === 'TOKEN_REFRESHED') return;
        const metaName =
          typeof session.user.user_metadata?.full_name === 'string'
            ? session.user.user_metadata.full_name
            : undefined;
        setAuthUserId(session.user.id);
        applyAuthenticatedUser(session.user.email, metaName, session.user.id);
        setIsAuthenticated(true);
      } else if (event === 'SIGNED_OUT') {
        setAuthUserId(null);
        setCurrentUser(CURRENT_USER);
        setCurrentUserRole(null);
        setCurrentUserAllowedRoutes(null);
        setProjectMemberRoles({});
        setIsAuthenticated(false);
        setActiveRoute('dashboard');
        resetAllWorkspaceData();
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [applyAuthenticatedUser, resetAllWorkspaceData]);

  useEffect(() => {
    if (isSupabaseConfigured && isAuthenticated && authUserId) {
      loadWorkspaceFromSupabase();
    }
  }, [isAuthenticated, authUserId, loadWorkspaceFromSupabase]);

  const effectiveAllowedRoutes = useMemo(() => {
    if (!isSupabaseConfigured) {
      const localCustom = loadLocalRoutePermissionsMap()[authUserId ?? 'local-admin'] ?? currentUserAllowedRoutes;
      return getEffectiveAllowedRoutes(currentUserRole ?? 'super_admin', localCustom);
    }
    return getEffectiveAllowedRoutes(currentUserRole, currentUserAllowedRoutes);
  }, [authUserId, currentUserRole, currentUserAllowedRoutes]);

  const notifications = useMemo(() => {
    const allowedSet = new Set<NavRoute>(effectiveAllowedRoutes);
    const readSet = new Set<string>(readNotifIds);
    return buildActiveNotifications({
      projectId: activeProjectId,
      materials: activeMaterials,
      materialRequests: activeMaterialRequests,
      procurement: activeProcurement,
      tasks: activeTasks,
      deadlines: activeDeadlines,
      equipment: activeEquipment,
      finance: activeFinance,
      eventNotifications,
      readIds: readSet,
    }).filter((n) => allowedSet.has(n.targetRoute));
  }, [
    effectiveAllowedRoutes,
    readNotifIds,
    activeProjectId,
    activeMaterials,
    activeMaterialRequests,
    activeProcurement,
    activeTasks,
    activeDeadlines,
    activeEquipment,
    activeFinance,
    eventNotifications,
  ]);

  useEffect(() => {
    if (isAuthenticated && effectiveAllowedRoutes.length > 0 && !effectiveAllowedRoutes.includes(activeRoute)) {
      setActiveRoute(effectiveAllowedRoutes[0]);
    }
  }, [isAuthenticated, effectiveAllowedRoutes, activeRoute]);

  const handleLogin = (email: string, fullName?: string) => {
    const nextUser = applyAuthenticatedUser(email, fullName);
    setIsAuthenticated(true);
    setActiveRoute('dashboard');
    notify(`Selamat datang kembali, ${nextUser.nama}.`, 'info');
  };

  const handleLogout = async () => {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut().catch(() => undefined);
      resetAllWorkspaceData();
    }
    setAuthUserId(null);
    setCurrentUser(CURRENT_USER);
    setCurrentUserRole(null);
    setCurrentUserAllowedRoutes(null);
    setProjectMemberRoles({});
    setIsAuthenticated(false);
    setActiveRoute('dashboard');
  };

  const totalContractValue = projects.reduce((sum, p) => sum + p.nilaiKontrak, 0);

  if (!isAuthenticated) {
    return (
      <>
        <LoginPage onLogin={handleLogin} />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // Synced CRUD helpers
  const addProject = (raw: Project) => {
    if (!guardAdminWrite('menambah proyek baru')) return;
    const p = ensureEntityId(raw, 'PRJ');
    setProjects((prev) => [...prev, p]);
    setSelectedProjectId(p.id);
    try {
      window.localStorage.setItem('kas_active_project_id_v1', p.id);
    } catch {
      // Abaikan kegagalan localStorage
    }
    runRemote(dbSync.upsertProject(p, authUserId), 'proyek');
  };
  const updateProject = (id: string, patch: Partial<Project>) => {
    if (!canEditProjectById(id)) {
      notify('Mode Lihat Saja: akun Anda tidak memiliki izin untuk mengubah proyek ini.', 'warning');
      return;
    }
    const cur = projects.find((p) => p.id === id);
    if (!cur) return;
    const next = { ...cur, ...patch };
    setProjects((prev) => prev.map((p) => (p.id === id ? next : p)));
    runRemote(dbSync.upsertProject(next, authUserId), 'proyek');
  };
  const deleteProject = (id: string) => {
    if (!guardAdminWrite('menghapus proyek')) return;
    setProjects((prev) => {
      const next = prev.filter((p) => p.id !== id);
      if (selectedProjectId === id) {
        const fallback = next[0]?.id ?? null;
        setSelectedProjectId(fallback);
        try {
          if (fallback) window.localStorage.setItem('kas_active_project_id_v1', fallback);
          else window.localStorage.removeItem('kas_active_project_id_v1');
        } catch {
          // Abaikan
        }
      }
      return next;
    });
    runRemote(dbSync.deleteById('projects', id, authUserId), 'penghapusan proyek');
  };

  const persistLocalAttendanceLogs = (nextLogs: AttendanceLog[]) => {
    if (isSupabaseConfigured && authUserId) return;
    try {
      window.localStorage.setItem('kas_attendance_logs_v1', JSON.stringify(nextLogs));
    } catch {
      // Abaikan error localStorage
    }
  };

  const syncWorkersFromLogs = (affectedIds: Set<string>, nextLogs: AttendanceLog[], tanggalTouched: string) => {
    const todayIso = getTodayIsoWib();
    const curMonth = getMonthKey(todayIso);
    const updatedWorkers: Worker[] = [];

    setWorkers((prev) =>
      prev.map((w) => {
        if (!affectedIds.has(w.id)) return w;
        const monthLogs = nextLogs.filter(
          (l) => l.manpowerId === w.id && l.tanggal.startsWith(curMonth),
        );
        const hariKerjaBulanIni = monthLogs.filter((l) => l.status === 'Hadir').length;
        const lemburJam = monthLogs.reduce((sum, l) => sum + (Number(l.lemburJam) || 0), 0);
        let statusKehadiran = w.statusKehadiran;
        if (tanggalTouched === todayIso) {
          const todayLog = nextLogs.find((l) => l.manpowerId === w.id && l.tanggal === todayIso);
          statusKehadiran = todayLog ? todayLog.status : 'Belum Absen';
        }
        const nextWorker: Worker = {
          ...w,
          hariKerjaBulanIni,
          lemburJam,
          statusKehadiran,
        };
        updatedWorkers.push(nextWorker);
        return nextWorker;
      }),
    );

    if (isSupabaseConfigured && authUserId) {
      for (const uw of updatedWorkers) {
        runRemote(dbSync.upsertWorker(uw, uw.projectId ?? activeProjectId, authUserId), 'sinkronisasi rekap absensi');
      }
    }
  };

  const handleUpsertAttendanceLog = (
    workerId: string,
    tanggal: string,
    status: AttendanceState,
    lemburJam = 0,
    catatan = '',
  ) => {
    if (!guardWrite('mengubah absensi')) return;
    const worker = workers.find((w) => w.id === workerId);
    const targetProjectId = worker?.projectId ?? activeProjectId;
    const cleanOt = status === 'Hadir' ? Math.max(0, Number(lemburJam) || 0) : 0;

    if (status === 'Belum Absen') {
      const nextLogs = attendanceLogs.filter(
        (l) => !(l.manpowerId === workerId && l.tanggal === tanggal),
      );
      setAttendanceLogs(nextLogs);
      persistLocalAttendanceLogs(nextLogs);
      runRemote(dbSync.deleteAttendanceLogByWorkerDate(workerId, tanggal, authUserId), 'hapus log absensi');
      syncWorkersFromLogs(new Set([workerId]), nextLogs, tanggal);
      return;
    }

    const existing = attendanceLogs.find((l) => l.manpowerId === workerId && l.tanggal === tanggal);
    const entry: AttendanceLog = existing
      ? { ...existing, status, lemburJam: cleanOt, catatan }
      : {
          id: createRecordId('ATLOG'),
          projectId: targetProjectId,
          manpowerId: workerId,
          tanggal,
          status,
          lemburJam: cleanOt,
          catatan,
        };
    const nextLogs = existing
      ? attendanceLogs.map((l) => (l.id === existing.id ? entry : l))
      : [entry, ...attendanceLogs];
    setAttendanceLogs(nextLogs);
    persistLocalAttendanceLogs(nextLogs);
    runRemote(dbSync.upsertAttendanceLog(entry, targetProjectId, authUserId), 'log absensi');
    syncWorkersFromLogs(new Set([workerId]), nextLogs, tanggal);
  };

  const handleBulkUpsertAttendanceLogs = (
    entries: {
      workerId: string;
      tanggal: string;
      status: Exclude<AttendanceState, 'Belum Absen'>;
      lemburJam: number;
      catatan?: string;
    }[],
  ) => {
    if (!guardWrite('mengubah absensi massal')) return;
    if (entries.length === 0) return;
    const tanggal = entries[0].tanggal;
    const byKey = new Map<string, AttendanceLog>();
    for (const l of attendanceLogs) {
      byKey.set(`${l.manpowerId}|${l.tanggal}`, l);
    }
    const upserts: AttendanceLog[] = [];
    const affectedIds = new Set<string>();
    for (const e of entries) {
      const key = `${e.workerId}|${e.tanggal}`;
      const existing = byKey.get(key);
      const worker = workers.find((w) => w.id === e.workerId);
      const record: AttendanceLog = existing
        ? {
            ...existing,
            status: e.status,
            lemburJam: e.status === 'Hadir' ? Math.max(0, Number(e.lemburJam) || 0) : 0,
            catatan: e.catatan ?? existing.catatan ?? '',
          }
        : {
            id: createRecordId('ATLOG'),
            projectId: worker?.projectId ?? activeProjectId,
            manpowerId: e.workerId,
            tanggal: e.tanggal,
            status: e.status,
            lemburJam: e.status === 'Hadir' ? Math.max(0, Number(e.lemburJam) || 0) : 0,
            catatan: e.catatan ?? '',
          };
      byKey.set(key, record);
      upserts.push(record);
      affectedIds.add(e.workerId);
    }
    const nextLogs = Array.from(byKey.values());
    setAttendanceLogs(nextLogs);
    persistLocalAttendanceLogs(nextLogs);
    runRemote(dbSync.bulkUpsertAttendanceLogs(upserts, activeProjectId, authUserId), 'absensi massal');
    syncWorkersFromLogs(affectedIds, nextLogs, tanggal);
  };

  const handleClearAttendanceDate = (tanggal: string) => {
    if (!guardWrite('mereset absensi')) return;
    const ids = activeWorkers.map((w) => w.id);
    const idSet = new Set(ids);
    const nextLogs = attendanceLogs.filter((l) => !(idSet.has(l.manpowerId) && l.tanggal === tanggal));
    setAttendanceLogs(nextLogs);
    persistLocalAttendanceLogs(nextLogs);
    runRemote(dbSync.deleteAttendanceLogsByDate(ids, tanggal, authUserId), 'reset log absensi');
    syncWorkersFromLogs(idSet, nextLogs, tanggal);
  };

  const workerProps = {
    workers: activeWorkers,
    categories: workCategories,
    onAddCategory: handleAddCategory,
    project: activeProject,
    onAddWorker: (raw: Worker) => {
      if (!guardWrite('menambah data personel')) return;
      const w = { ...ensureEntityId(raw, 'WRK'), projectId: activeProjectId };
      saveWorkerWageConfig(w.id, {
        tipeUpah: w.tipeUpah === 'Bulanan' ? 'Bulanan' : 'Harian',
        upahBulanan: w.tipeUpah === 'Bulanan' ? Math.max(0, Math.round(w.upahBulanan ?? 0)) : 0,
      });
      setWorkers((prev) => [w, ...prev]);
      runRemote(dbSync.upsertWorker(w, activeProjectId, authUserId), 'tenaga kerja');
    },
    onUpdateWorker: (id: string, patch: Partial<Worker>) => {
      if (!guardWrite('mengubah data personel')) return;
      const cur = workers.find((w) => w.id === id);
      if (!cur) return;
      const next = { ...cur, ...patch };
      saveWorkerWageConfig(next.id, {
        tipeUpah: next.tipeUpah === 'Bulanan' ? 'Bulanan' : 'Harian',
        upahBulanan: next.tipeUpah === 'Bulanan' ? Math.max(0, Math.round(next.upahBulanan ?? 0)) : 0,
      });
      setWorkers((prev) => prev.map((w) => (w.id === id ? next : w)));
      runRemote(dbSync.upsertWorker(next, next.projectId ?? activeProjectId, authUserId), 'tenaga kerja');
    },
    onDeleteWorker: (id: string) => {
      if (!guardWrite('menghapus data personel')) return;
      removeWorkerWageConfig(id);
      setWorkers((prev) => prev.filter((w) => w.id !== id));
      setAttendanceLogs((prev) => {
        const next = prev.filter((l) => l.manpowerId !== id);
        persistLocalAttendanceLogs(next);
        return next;
      });
      runRemote(dbSync.deleteById('manpower', id, authUserId), 'penghapusan tenaga kerja');
    },
    onNotify: notify,
  };

  const renderContent = () => {
    switch (activeRoute) {
      case 'dashboard':
        return (
          <DashboardView
            user={currentUser}
            projects={projects}
            rabItems={activeRabItems}
            financeEntries={activeFinance}
            progressReports={activeProgressReports}
            workers={activeWorkers}
            deadlines={activeDeadlines}
            activities={activeActivities}
            allowedRoutes={effectiveAllowedRoutes}
            readOnly={isReadOnly}
            hideFinanceKpis={effectiveRole === 'viewer'}
            canCreateProject={canCreateProject}
            canEditProject={canEditProjectById}
            canDeleteProject={canDeleteProject}
            onNavigate={setActiveRoute}
            onAddProject={addProject}
            onUpdateProject={updateProject}
            onDeleteProject={deleteProject}
            onAddDeadline={(raw) => {
              if (!guardWrite('menambah deadline')) return;
              const item = { ...ensureEntityId(raw, 'DL'), projectId: activeProjectId };
              setDeadlines((prev) => [item, ...prev]);
              runRemote(dbSync.upsertDeadline(item, activeProjectId, authUserId), 'deadline');
            }}
            onUpdateDeadline={(id, patch) => {
              if (!guardWrite('mengubah deadline')) return;
              const cur = deadlines.find((d) => d.id === id);
              if (!cur) return;
              const next = { ...cur, ...patch };
              setDeadlines((prev) => prev.map((d) => (d.id === id ? next : d)));
              runRemote(dbSync.upsertDeadline(next, next.projectId ?? activeProjectId, authUserId), 'deadline');
            }}
            onDeleteDeadline={(id) => {
              if (!guardWrite('menghapus deadline')) return;
              setDeadlines((prev) => prev.filter((d) => d.id !== id));
              runRemote(dbSync.deleteById('deadlines', id, authUserId), 'penghapusan deadline');
            }}
            onAddActivity={(raw) => {
              if (!guardWrite('menambah aktivitas lapangan')) return;
              const item = { ...ensureEntityId(raw, 'ACT'), projectId: activeProjectId };
              setActivities((prev) => [item, ...prev]);
              runRemote(dbSync.upsertFieldActivity(item, activeProjectId, authUserId), 'aktivitas lapangan');
            }}
            onUpdateActivity={(id, patch) => {
              if (!guardWrite('mengubah aktivitas lapangan')) return;
              const cur = activities.find((a) => a.id === id);
              if (!cur) return;
              const next = { ...cur, ...patch };
              setActivities((prev) => prev.map((a) => (a.id === id ? next : a)));
              runRemote(dbSync.upsertFieldActivity(next, next.projectId ?? activeProjectId, authUserId), 'aktivitas lapangan');
            }}
            onDeleteActivity={(id) => {
              if (!guardWrite('menghapus aktivitas lapangan')) return;
              setActivities((prev) => prev.filter((a) => a.id !== id));
              runRemote(dbSync.deleteById('field_activities', id, authUserId), 'penghapusan aktivitas');
            }}
            onNotify={notify}
          />
        );
      case 'proyek':
        return (
          <ProjectsView
            projects={projects}
            canCreate={canCreateProject}
            canEditProject={canEditProjectById}
            canDeleteProject={canDeleteProject}
            canOpenRab={effectiveAllowedRoutes.includes('rab')}
            onAddProject={addProject}
            onUpdateProject={updateProject}
            onDeleteProject={deleteProject}
            onNavigate={setActiveRoute}
            onNotify={notify}
          />
        );
      case 'rab':
        return (
          <RabView
            key={activeProjectId ?? 'rab-all'}
            items={activeRabItems}
            ahspItems={ahspItems}
            categories={workCategories}
            onAddCategory={handleAddCategory}
            priceDatabase={priceDatabase}
            priceDbSource={priceDbSource}
            onImportPriceDb={handleImportPriceDb}
            onAddPriceDbItem={handleAddPriceDbItem}
            onUpdatePriceDbItem={handleUpdatePriceDbItem}
            onDeletePriceDbItem={handleDeletePriceDbItem}
            onClearPriceDb={handleClearPriceDb}
            onAddItem={(raw) => {
              if (!guardWrite('menambah item RAB')) return;
              const item = { ...ensureEntityId(raw, 'RAB'), projectId: activeProjectId };
              setRabItems((prev) => [...prev, item]);
              runRemote(dbSync.upsertRabItem(item, activeProjectId, authUserId), 'item RAB');
            }}
            onUpdateItem={(id, patch) => {
              if (!guardWrite('mengubah item RAB')) return;
              const cur = rabItems.find((i) => i.id === id);
              if (!cur) return;
              const next = { ...cur, ...patch };
              setRabItems((prev) => prev.map((i) => (i.id === id ? next : i)));
              runRemote(dbSync.upsertRabItem(next, next.projectId ?? activeProjectId, authUserId), 'item RAB');
            }}
            onDeleteItem={(id) => {
              if (!guardWrite('menghapus item RAB')) return;
              setRabItems((prev) => prev.filter((i) => i.id !== id));
              runRemote(dbSync.deleteById('rab_items', id, authUserId), 'penghapusan item RAB');
            }}
            onImportItems={handleImportRabItems}
            onNotify={notify}
          />
        );
      case 'boq':
        return (
          <BoqView
            key={activeProjectId ?? 'boq-all'}
            items={activeBoqItems}
            categories={workCategories}
            onAddCategory={handleAddCategory}
            onAddItem={(raw) => {
              if (!guardWrite('menambah item BOQ')) return;
              const item = { ...ensureEntityId(raw, 'BOQ'), projectId: activeProjectId };
              setBoqItems((prev) => [...prev, item]);
              runRemote(dbSync.upsertBoqItem(item, activeProjectId, authUserId), 'item BOQ');
            }}
            onUpdateItem={(id, patch) => {
              if (!guardWrite('mengubah item BOQ')) return;
              const cur = boqItems.find((b) => b.id === id);
              if (!cur) return;
              const next = { ...cur, ...patch };
              setBoqItems((prev) => prev.map((b) => (b.id === id ? next : b)));
              runRemote(dbSync.upsertBoqItem(next, next.projectId ?? activeProjectId, authUserId), 'item BOQ');
            }}
            onDeleteItem={(id) => {
              if (!guardWrite('menghapus item BOQ')) return;
              setBoqItems((prev) => prev.filter((b) => b.id !== id));
              runRemote(dbSync.deleteById('boq_items', id, authUserId), 'penghapusan item BOQ');
            }}
            onNotify={notify}
          />
        );
      case 'analisa-harga':
        return (
          <AhspView
            items={ahspItems}
            categories={workCategories}
            onAddCategory={handleAddCategory}
            onAddItem={(raw) => {
              if (!guardWrite('menambah AHSP')) return;
              const item = ensureEntityId(raw, 'AHSP');
              setAhspItems((prev) => [...prev, item]);
              runRemote(dbSync.upsertAhspItem(item, authUserId), 'data AHSP');
            }}
            onUpdateItem={(id, patch) => {
              if (!guardWrite('mengubah AHSP')) return;
              const cur = ahspItems.find((a) => a.id === id);
              if (!cur) return;
              const next = { ...cur, ...patch };
              setAhspItems((prev) => prev.map((a) => (a.id === id ? next : a)));
              runRemote(dbSync.upsertAhspItem(next, authUserId), 'data AHSP');
            }}
            onDeleteItem={(id) => {
              if (!guardWrite('menghapus AHSP')) return;
              setAhspItems((prev) => prev.filter((a) => a.id !== id));
              runRemote(dbSync.deleteById('ahsp_items', id, authUserId), 'penghapusan AHSP');
            }}
            onNotify={notify}
          />
        );
      case 'backup-volume':
        return (
          <BackupVolumeView
            key={activeProjectId ?? 'bv-all'}
            items={activeBackupVolumes}
            categories={workCategories}
            onAddCategory={handleAddCategory}
            onAddItem={(raw) => {
              if (!guardWrite('menambah backup volume')) return;
              const item = { ...ensureEntityId(raw, 'BV'), projectId: activeProjectId };
              setBackupVolumes((prev) => [...prev, item]);
              runRemote(dbSync.upsertBackupVolume(item, activeProjectId, authUserId), 'backup volume');
            }}
            onUpdateItem={(id, patch) => {
              if (!guardWrite('mengubah backup volume')) return;
              const cur = backupVolumes.find((b) => b.id === id);
              if (!cur) return;
              const next = { ...cur, ...patch };
              setBackupVolumes((prev) => prev.map((b) => (b.id === id ? next : b)));
              runRemote(dbSync.upsertBackupVolume(next, next.projectId ?? activeProjectId, authUserId), 'backup volume');
            }}
            onDeleteItem={(id) => {
              if (!guardWrite('menghapus backup volume')) return;
              setBackupVolumes((prev) => prev.filter((b) => b.id !== id));
              runRemote(dbSync.deleteById('backup_volumes', id, authUserId), 'penghapusan backup volume');
            }}
            onNotify={notify}
          />
        );
      case 'schedule':
        return (
          <ScheduleView
            key={activeProjectId ?? 'sch-all'}
            milestones={activeMilestones}
            progressReports={activeProgressReports}
            rabItems={activeRabItems}
            workers={activeWorkers}
            categories={workCategories}
            readOnly={isReadOnly}
            onAddCategory={handleAddCategory}
            onAddMilestone={(raw) => {
              if (!guardWrite('menambah milestone jadwal')) return;
              const ms = { ...ensureEntityId(raw, 'MS'), projectId: activeProjectId };
              setMilestones((prev) => [...prev, ms]);
              runRemote(dbSync.upsertMilestone(ms, activeProjectId, authUserId), 'milestone jadwal');
            }}
            onUpdateMilestone={(id, patch) => {
              if (!guardWrite('mengubah jadwal')) return;
              const cur = milestones.find((m) => m.id === id);
              if (!cur) return;
              const next = { ...cur, ...patch };
              setMilestones((prev) => prev.map((m) => (m.id === id ? next : m)));
              runRemote(dbSync.upsertMilestone(next, next.projectId ?? activeProjectId, authUserId), 'milestone jadwal');
            }}
            onDeleteMilestone={(id) => {
              if (!guardWrite('menghapus milestone jadwal')) return;
              setMilestones((prev) => prev.filter((m) => m.id !== id));
              runRemote(dbSync.deleteById('schedule_milestones', id, authUserId), 'penghapusan milestone');
            }}
            onOpenProgress={
              effectiveAllowedRoutes.includes('progress') ? () => setActiveRoute('progress') : undefined
            }
            onNotify={notify}
          />
        );
      case 'tasks':
        return (
          <TasksView
            key={activeProjectId ?? 'tsk-all'}
            tasks={activeTasks}
            readOnly={isReadOnly}
            onAddTask={(raw) => {
              if (!guardWrite('menambah tugas')) return;
              const t = { ...ensureEntityId(raw, 'TSK'), projectId: activeProjectId };
              setTasks((prev) => [t, ...prev]);
              runRemote(dbSync.upsertTask(t, activeProjectId, authUserId), 'tugas');
            }}
            onUpdateTask={(id, patch) => {
              if (!guardWrite('mengubah tugas')) return;
              const cur = tasks.find((t) => t.id === id);
              if (!cur) return;
              const next = { ...cur, ...patch };
              setTasks((prev) => prev.map((t) => (t.id === id ? next : t)));
              runRemote(dbSync.upsertTask(next, next.projectId ?? activeProjectId, authUserId), 'tugas');
            }}
            onDeleteTask={(id) => {
              if (!guardWrite('menghapus tugas')) return;
              setTasks((prev) => prev.filter((t) => t.id !== id));
              runRemote(dbSync.deleteById('project_tasks', id, authUserId), 'penghapusan tugas');
            }}
            onNotify={notify}
          />
        );
      case 'progress':
        return (
          <ProgressView
            key={activeProjectId ?? 'prg-all'}
            reports={activeProgressReports}
            project={activeProject}
            rabItems={activeRabItems}
            milestones={activeMilestones}
            workers={activeWorkers}
            tasks={activeTasks}
            defaultReporter={currentUser.nama}
            readOnly={isReadOnly}
            onAddReport={(raw) => {
              if (!guardWrite('menambah laporan progress')) return;
              const rep = { ...ensureEntityId(raw, 'PRG'), projectId: activeProjectId };
              const isLatest = activeProgressReports.every((r) => rep.mingguKe >= r.mingguKe);
              setProgressReports((prev) => [rep, ...prev]);
              runRemote(dbSync.upsertProgressReport(rep, activeProjectId, authUserId), 'laporan progress');
              if (activeProject && isLatest) {
                const updatedProj = { ...activeProject, progressFisik: rep.actualPct };
                setProjects((prev) =>
                  prev.map((p) => (p.id === activeProject.id ? updatedProj : p)),
                );
                runRemote(dbSync.upsertProject(updatedProj, authUserId), 'progress proyek');
              }
              pushBellNotification(
                `Laporan Progress Minggu ke-${rep.mingguKe}`,
                `Realisasi ${rep.actualPct}% (rencana ${rep.plannedPct}%) oleh ${rep.pelapor || currentUser.nama}.`,
                'progress',
                'success',
              );
            }}
            onUpdateReport={(id, patch) => {
              if (!guardWrite('mengubah laporan progress')) return;
              const cur = progressReports.find((r) => r.id === id);
              if (!cur) return;
              const next = { ...cur, ...patch };
              const targetProjId = next.projectId ?? activeProjectId;
              setProgressReports((prev) => prev.map((r) => (r.id === id ? next : r)));
              runRemote(dbSync.upsertProgressReport(next, targetProjId, authUserId), 'laporan progress');
              const projectReports = activeProgressReports.map((r) => (r.id === id ? next : r));
              const isLatest = projectReports.every((r) => next.mingguKe >= r.mingguKe);
              if (activeProject && isLatest && patch.actualPct !== undefined) {
                const updatedProj = { ...activeProject, progressFisik: next.actualPct };
                setProjects((prev) =>
                  prev.map((p) => (p.id === activeProject.id ? updatedProj : p)),
                );
                runRemote(dbSync.upsertProject(updatedProj, authUserId), 'progress proyek');
              }
            }}
            onDeleteReport={(id) => {
              if (!guardWrite('menghapus laporan progress')) return;
              setProgressReports((prev) => prev.filter((r) => r.id !== id));
              runRemote(dbSync.deleteById('progress_logs', id, authUserId), 'penghapusan laporan progress');
            }}
            onNavigateRab={
              effectiveAllowedRoutes.includes('rab') ? () => setActiveRoute('rab') : undefined
            }
            onNotify={notify}
          />
        );
      case 'manpower':
        return <ManpowerView key={activeProjectId ?? 'mp-all'} {...workerProps} />;
      case 'attendance':
        return (
          <AttendanceView
            key={activeProjectId ?? 'att-all'}
            {...workerProps}
            attendanceLogs={activeAttendanceLogs}
            onUpsertLog={handleUpsertAttendanceLog}
            onBulkUpsertLogs={handleBulkUpsertAttendanceLogs}
            onClearDateLogs={handleClearAttendanceDate}
          />
        );
      case 'payroll':
        return (
          <PayrollView
            key={activeProjectId ?? 'pay-all'}
            {...workerProps}
            attendanceLogs={activeAttendanceLogs}
          />
        );
      case 'materials':
        return (
          <MaterialsView
            key={activeProjectId ?? 'mat-all'}
            items={activeMaterials}
            categories={workCategories}
            onAddCategory={handleAddCategory}
            project={activeProject}
            vendors={vendors}
            defaultRequester={currentUser.nama}
            userId={authUserId}
            readOnly={isReadOnly}
            onAddItem={(raw) => {
              if (!guardWrite('menambah material')) return;
              const item = { ...ensureEntityId(raw, 'MAT'), projectId: activeProjectId };
              setMaterials((prev) => [...prev, item]);
              runRemote(dbSync.upsertMaterial(item, activeProjectId, authUserId), 'material');
            }}
            onUpdateItem={(id, patch) => {
              if (!guardWrite('mengubah material')) return;
              const cur = materials.find((m) => m.id === id);
              if (!cur) return;
              const next = { ...cur, ...patch };
              setMaterials((prev) => prev.map((m) => (m.id === id ? next : m)));
              runRemote(dbSync.upsertMaterial(next, next.projectId ?? activeProjectId, authUserId), 'material');
            }}
            onDeleteItem={(id) => {
              if (!guardWrite('menghapus material')) return;
              setMaterials((prev) => prev.filter((m) => m.id !== id));
              runRemote(dbSync.deleteById('materials', id, authUserId), 'penghapusan material');
            }}
            onAdjustStock={(id, delta) => {
              if (!guardWrite('menyesuaikan stok material')) return;
              const cur = materials.find((m) => m.id === id);
              if (!cur) return;
              const next = {
                ...cur,
                stok: Math.max(0, cur.stok + delta),
                terakhirUpdate: getTodayIsoWib(),
              };
              setMaterials((prev) => prev.map((m) => (m.id === id ? next : m)));
              runRemote(dbSync.upsertMaterial(next, next.projectId ?? activeProjectId, authUserId), 'penyesuaian stok');
            }}
            onCreateDraftPo={(raw) => {
              if (!guardWrite('membuat draft PO')) return;
              const po = { ...ensureEntityId(raw, 'PO'), projectId: activeProjectId };
              setProcurement((prev) => [po, ...prev]);
              runRemote(dbSync.upsertProcurementOrder(po, activeProjectId, authUserId), 'draft PO material');
              pushBellNotification(
                `Draft PO Dibuat: ${po.nomorPo}`,
                `${po.item} (${po.jumlah}) menunggu tindak lanjut di Procurement.`,
                'procurement',
                'info',
              );
            }}
            onNotify={notify}
          />
        );
      case 'equipment':
        return (
          <EquipmentView
            key={activeProjectId ?? 'eqp-all'}
            items={activeEquipment}
            project={activeProject}
            workers={activeWorkers}
            vendors={vendors}
            readOnly={isReadOnly}
            onAddItem={(raw) => {
              if (!guardWrite('menambah peralatan')) return;
              const item = { ...ensureEntityId(raw, 'EQP'), projectId: activeProjectId };
              setEquipment((prev) => [...prev, item]);
              runRemote(dbSync.upsertEquipment(item, activeProjectId, authUserId), 'peralatan');
            }}
            onUpdateItem={(id, patch) => {
              if (!guardWrite('mengubah peralatan')) return;
              const cur = equipment.find((e) => e.id === id);
              if (!cur) return;
              const next = { ...cur, ...patch };
              setEquipment((prev) => prev.map((e) => (e.id === id ? next : e)));
              runRemote(dbSync.upsertEquipment(next, next.projectId ?? activeProjectId, authUserId), 'peralatan');
            }}
            onDeleteItem={(id) => {
              if (!guardWrite('menghapus peralatan')) return;
              setEquipment((prev) => prev.filter((e) => e.id !== id));
              runRemote(dbSync.deleteById('equipment', id, authUserId), 'penghapusan peralatan');
            }}
            onNotify={notify}
          />
        );
      case 'procurement':
        return (
          <ProcurementView
            key={activeProjectId ?? 'po-all'}
            orders={activeProcurement}
            vendors={vendors}
            onAddOrder={(raw) => {
              if (!guardWrite('menambah PO')) return;
              const po = { ...ensureEntityId(raw, 'PO'), projectId: activeProjectId };
              setProcurement((prev) => [po, ...prev]);
              runRemote(dbSync.upsertProcurementOrder(po, activeProjectId, authUserId), 'pengadaan PO');
              pushBellNotification(
                `PO Baru: ${po.nomorPo}`,
                `${po.item} (${po.vendor}) — status ${po.status}.`,
                'procurement',
                po.status === 'Menunggu Persetujuan' ? 'warning' : 'info',
              );
            }}
            onUpdateOrder={(id, patch) => {
              if (!guardWrite('mengubah PO')) return;
              const cur = procurement.find((po) => po.id === id);
              if (!cur) return;
              const next = { ...cur, ...patch };
              setProcurement((prev) => prev.map((po) => (po.id === id ? next : po)));
              runRemote(dbSync.upsertProcurementOrder(next, next.projectId ?? activeProjectId, authUserId), 'pengadaan PO');
            }}
            onDeleteOrder={(id) => {
              if (!guardWrite('menghapus PO')) return;
              setProcurement((prev) => prev.filter((po) => po.id !== id));
              runRemote(dbSync.deleteById('procurement_orders', id, authUserId), 'penghapusan PO');
            }}
            onNotify={notify}
          />
        );
      case 'vendors':
        return (
          <VendorsView
            vendors={vendors}
            onAddVendor={(raw) => {
              if (!guardWrite('menambah vendor')) return;
              const v = ensureEntityId(raw, 'VND');
              setVendors((prev) => [...prev, v]);
              runRemote(dbSync.upsertVendor(v, authUserId), 'vendor');
            }}
            onUpdateVendor={(id, patch) => {
              if (!guardWrite('mengubah vendor')) return;
              const cur = vendors.find((v) => v.id === id);
              if (!cur) return;
              const next = { ...cur, ...patch };
              setVendors((prev) => prev.map((v) => (v.id === id ? next : v)));
              runRemote(dbSync.upsertVendor(next, authUserId), 'vendor');
            }}
            onDeleteVendor={(id) => {
              if (!guardWrite('menghapus vendor')) return;
              setVendors((prev) => prev.filter((v) => v.id !== id));
              runRemote(dbSync.deleteById('vendors', id, authUserId), 'penghapusan vendor');
            }}
            onNotify={notify}
          />
        );
      case 'finance':
        return (
          <FinanceView
            key={activeProjectId ?? 'fin-all'}
            entries={activeFinance}
            contractValue={activeProject?.nilaiKontrak ?? totalContractValue}
            project={activeProject}
            categories={workCategories}
            onAddCategory={handleAddCategory}
            rabItems={activeRabItems}
            procurementOrders={activeProcurement}
            vendors={vendors}
            workers={activeWorkers}
            equipment={activeEquipment}
            onAddEntry={(raw) => {
              if (!guardWrite('menambah transaksi keuangan')) return '';
              const entry = { ...ensureEntityId(raw, 'FIN'), projectId: activeProjectId };
              setFinance((prev) => [entry, ...prev]);
              runRemote(dbSync.upsertFinanceEntry(entry, activeProjectId, authUserId), 'transaksi keuangan');
              pushBellNotification(
                `Transaksi ${entry.tipe}: ${entry.referensi || entry.kategori}`,
                `${entry.deskripsi} (${entry.status}).`,
                'finance',
                entry.status === 'Menunggu' ? 'warning' : 'success',
              );
              return entry.id;
            }}
            onUpdateEntry={(id, patch) => {
              if (!guardWrite('mengubah transaksi keuangan')) return;
              const cur = finance.find((f) => f.id === id);
              if (!cur) return;
              const next = { ...cur, ...patch };
              setFinance((prev) => prev.map((f) => (f.id === id ? next : f)));
              runRemote(dbSync.upsertFinanceEntry(next, next.projectId ?? activeProjectId, authUserId), 'transaksi keuangan');
            }}
            onDeleteEntry={(id) => {
              if (!guardWrite('menghapus transaksi keuangan')) return;
              setFinance((prev) => prev.filter((f) => f.id !== id));
              runRemote(dbSync.deleteById('finance_entries', id, authUserId), 'penghapusan transaksi');
            }}
            onToggleVerify={(id) => {
              if (!guardWrite('memverifikasi transaksi keuangan')) return;
              const cur = finance.find((f) => f.id === id);
              if (!cur) return;
              const next: FinanceEntry = {
                ...cur,
                status: cur.status === 'Terverifikasi' ? 'Menunggu' : 'Terverifikasi',
              };
              setFinance((prev) => prev.map((f) => (f.id === id ? next : f)));
              runRemote(dbSync.upsertFinanceEntry(next, next.projectId ?? activeProjectId, authUserId), 'verifikasi keuangan');
            }}
            onNotify={notify}
          />
        );
      case 'documents':
        return (
          <DocumentsView
            key={activeProjectId ?? 'doc-all'}
            documents={activeDocuments}
            projectId={activeProjectId}
            userId={authUserId}
            defaultUploader={currentUser.nama}
            readOnly={isReadOnly}
            onAddDocument={(raw) => {
              if (!guardWrite('mengunggah dokumen')) return;
              const doc = { ...ensureEntityId(raw, 'DOC'), projectId: activeProjectId };
              setDocuments((prev) => [doc, ...prev]);
              runRemote(dbSync.upsertDocument(doc, activeProjectId, authUserId), 'dokumen');
              pushBellNotification(
                `Dokumen Diunggah: ${doc.nama}`,
                `${doc.kategori} · oleh ${doc.pengunggah || currentUser.nama}.`,
                'documents',
                'info',
              );
            }}
            onUpdateDocument={(id, patch) => {
              if (!guardWrite('mengubah dokumen')) return;
              const cur = documents.find((d) => d.id === id);
              if (!cur) return;
              const next = { ...cur, ...patch };
              setDocuments((prev) => prev.map((d) => (d.id === id ? next : d)));
              runRemote(dbSync.upsertDocument(next, next.projectId ?? activeProjectId, authUserId), 'dokumen');
            }}
            onDeleteDocument={(id) => {
              if (!guardWrite('menghapus dokumen')) return;
              const cur = documents.find((d) => d.id === id);
              if (cur?.filePath) {
                void dbSync.deleteDocumentFile(cur.filePath);
              }
              setDocuments((prev) => prev.filter((d) => d.id !== id));
              runRemote(dbSync.deleteById('documents', id, authUserId), 'penghapusan dokumen');
            }}
            onNotify={notify}
          />
        );
      case 'users':
        return (
          <UsersView
            authUserId={authUserId}
            currentUser={currentUser}
            projects={projects}
            activeProjectId={activeProjectId}
            onCurrentUserPermissionsChange={(role, allowedRoutes) => {
              setCurrentUserRole(role);
              setCurrentUserAllowedRoutes(allowedRoutes);
            }}
            onNotify={notify}
          />
        );
      default:
        return null;
    }
  };

  const isCurrentRouteAllowed = effectiveAllowedRoutes.includes(activeRoute);

  return (
    <>
      <AppShell
        activeRoute={activeRoute}
        onNavigate={(nextRoute) => {
          if (!effectiveAllowedRoutes.includes(nextRoute)) {
            notify('Anda tidak memiliki izin untuk membuka halaman tersebut.', 'warning');
            return;
          }
          setActiveRoute(nextRoute);
        }}
        allowedRoutes={effectiveAllowedRoutes}
        readOnly={isReadOnly}
        canCreateProject={canCreateProject}
        user={currentUser}
        onLogout={handleLogout}
        projects={projects}
        activeProjectId={activeProjectId}
        onSelectProject={handleSelectProject}
        documents={activeDocuments}
        vendors={vendors}
        notifications={notifications}
        onMarkNotificationRead={handleMarkNotificationRead}
        onMarkAllNotificationsRead={() => {
          const allIds = notifications.map((n) => n.id);
          setReadNotifIds((prev) => {
            const next = Array.from(new Set([...prev, ...allIds]));
            saveReadNotificationIds(notifUserKey, next);
            return next;
          });
        }}
      >
        {isCurrentRouteAllowed ? (
          renderContent()
        ) : (
          <div className="min-h-[60vh] flex items-center justify-center p-6">
            <div className="kas-card rounded-2xl p-8 max-w-md w-full text-center space-y-4">
              <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-400 flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display font-bold text-xl text-white">
                  Akses Halaman Dibatasi
                </h2>
                <p className="text-sm text-slate-400 leading-relaxed">
                  Akun Anda tidak memiliki izin untuk membuka halaman ini. Hubungi Super Admin atau
                  Project Manager untuk menyesuaikan hak akses Anda.
                </p>
              </div>
              {effectiveAllowedRoutes.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveRoute(effectiveAllowedRoutes[0])}
                  className="inline-flex items-center justify-center h-9 px-4 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer"
                >
                  Kembali ke Halaman yang Diizinkan
                </button>
              )}
            </div>
          </div>
        )}
      </AppShell>
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
