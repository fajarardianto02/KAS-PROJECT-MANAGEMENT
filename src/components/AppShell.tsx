import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Building2,
  Calculator,
  CalendarDays,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  CreditCard,
  FileText,
  FolderOpen,
  Eye,
  LayoutDashboard,
  LogOut,
  Menu,
  MoreVertical,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldCheck,
  ShoppingCart,
  Store,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  DocumentItem,
  NavRoute,
  NotificationItem,
  Project,
  UserProfile,
  Vendor,
} from '../types';
import { BrandLogo } from './BrandLogo';
import { OfflineIndicator } from './OfflineIndicator';
import { PWAInstallButton } from './PWAInstallButton';

interface AppShellProps {
  activeRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
  allowedRoutes?: NavRoute[];
  readOnly?: boolean;
  canCreateProject?: boolean;
  user: UserProfile;
  onLogout: () => void;
  projects: Project[];
  activeProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  documents: DocumentItem[];
  vendors: Vendor[];
  notifications: NotificationItem[];
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  children: ReactNode;
}

interface NavItemDef {
  id: NavRoute | 'rab-group';
  label: string;
  icon: typeof LayoutDashboard;
  hasChevron?: boolean;
  children?: { id: NavRoute; label: string }[];
}

const NAV_ITEMS: NavItemDef[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'proyek', label: 'Proyek', icon: Building2 },
  {
    id: 'rab-group',
    label: 'RAB / BOQ',
    icon: Calculator,
    children: [
      { id: 'rab', label: 'RAB' },
      { id: 'boq', label: 'BOQ' },
      { id: 'analisa-harga', label: 'Analisa Harga' },
      { id: 'backup-volume', label: 'Backup Volume' },
    ],
  },
  { id: 'schedule', label: 'Schedule', icon: CalendarDays, hasChevron: true },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'progress', label: 'Progress', icon: TrendingUp, hasChevron: true },
  { id: 'manpower', label: 'Manpower', icon: Users },
  { id: 'attendance', label: 'Attendance', icon: Clock },
  { id: 'payroll', label: 'Payroll', icon: CreditCard },
  { id: 'materials', label: 'Materials', icon: Package, hasChevron: true },
  { id: 'equipment', label: 'Equipment', icon: Truck, hasChevron: true },
  { id: 'procurement', label: 'Procurement', icon: ShoppingCart },
  { id: 'vendors', label: 'Vendors', icon: Store },
  { id: 'finance', label: 'Finance', icon: Wallet, hasChevron: true },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'users', label: 'Pengguna & Akses', icon: ShieldCheck },
];

const ALL_SEARCHABLE_ROUTES: { route: NavRoute; label: string; group: string }[] = [
  { route: 'dashboard', label: 'Dashboard Utama', group: 'Ringkasan' },
  { route: 'proyek', label: 'Proyek', group: 'Manajemen Proyek' },
  { route: 'rab', label: 'RAB (Rencana Anggaran Biaya)', group: 'RAB / BOQ' },
  { route: 'boq', label: 'BOQ (Bill of Quantities)', group: 'RAB / BOQ' },
  { route: 'analisa-harga', label: 'Analisa Harga (AHSP)', group: 'RAB / BOQ' },
  { route: 'backup-volume', label: 'Backup Volume', group: 'RAB / BOQ' },
  { route: 'schedule', label: 'Schedule & Kurva S', group: 'Operasional' },
  { route: 'tasks', label: 'Tasks / Tugas Lapangan', group: 'Operasional' },
  { route: 'progress', label: 'Progress Mingguan', group: 'Operasional' },
  { route: 'manpower', label: 'Manpower (48 Personel)', group: 'SDM' },
  { route: 'attendance', label: 'Attendance / Absensi', group: 'SDM' },
  { route: 'payroll', label: 'Payroll / Upah Tenaga Kerja', group: 'SDM' },
  { route: 'materials', label: 'Materials / Stok Gudang', group: 'Logistik' },
  { route: 'equipment', label: 'Equipment / Alat Proyek', group: 'Logistik' },
  { route: 'procurement', label: 'Procurement / Purchase Order', group: 'Pengadaan' },
  { route: 'vendors', label: 'Vendors / Pemasok', group: 'Pengadaan' },
  { route: 'finance', label: 'Finance / Cashflow', group: 'Keuangan' },
  { route: 'documents', label: 'Documents / Arsip Proyek', group: 'Dokumen' },
  { route: 'users', label: 'Pengguna & Akses (RBAC)', group: 'Pengaturan' },
];

export function AppShell({
  activeRoute,
  onNavigate,
  allowedRoutes,
  readOnly = false,
  canCreateProject = true,
  user,
  onLogout,
  projects,
  activeProjectId,
  onSelectProject,
  documents,
  vendors,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  children,
}: AppShellProps) {
  const allowedSet = useMemo(
    () => (allowedRoutes ? new Set<NavRoute>(allowedRoutes) : null),
    [allowedRoutes],
  );
  const isRouteAllowed = (route: NavRoute) => !allowedSet || allowedSet.has(route);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [rabExpanded, setRabExpanded] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [sidebarProfileOpen, setSidebarProfileOpen] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  const unreadCount = notifications.filter((n) => !n.dibaca).length;

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const matches: { id: string; label: string; sub: string; route: NavRoute; kind: string }[] = [];

    projects.forEach((p) => {
      if (isRouteAllowed('proyek') && (p.nama.toLowerCase().includes(q) || p.kode.toLowerCase().includes(q) || p.lokasi.toLowerCase().includes(q))) {
        matches.push({ id: p.id, label: p.nama, sub: `${p.kode} · ${p.lokasi}`, route: 'proyek', kind: 'Proyek' });
      }
    });
    ALL_SEARCHABLE_ROUTES.forEach((r) => {
      if (isRouteAllowed(r.route) && (r.label.toLowerCase().includes(q) || r.group.toLowerCase().includes(q))) {
        matches.push({ id: `rt-${r.route}`, label: r.label, sub: r.group, route: r.route, kind: 'Menu' });
      }
    });
    documents.forEach((d) => {
      if (isRouteAllowed('documents') && (d.nama.toLowerCase().includes(q) || d.kode.toLowerCase().includes(q))) {
        matches.push({ id: d.id, label: d.nama, sub: `${d.kode} · ${d.kategori}`, route: 'documents', kind: 'Dokumen' });
      }
    });
    vendors.forEach((v) => {
      if (isRouteAllowed('vendors') && (v.nama.toLowerCase().includes(q) || v.bidang.toLowerCase().includes(q))) {
        matches.push({ id: v.id, label: v.nama, sub: v.bidang, route: 'vendors', kind: 'Vendor' });
      }
    });

    return matches.slice(0, 7);
  }, [searchQuery, projects, documents, vendors, allowedSet]);

  const isRabChildActive = ['rab', 'boq', 'analisa-harga', 'backup-volume'].includes(activeRoute);

  const handleSelectRoute = (route: NavRoute) => {
    onNavigate(route);
    setMobileMenuOpen(false);
    setSearchFocused(false);
    setSearchQuery('');
  };

  const renderSidebarContent = (isMobile = false) => {
    const collapsed = !isMobile && sidebarCollapsed;

    return (
      <div className="flex flex-col h-full bg-[#071220] border-r border-[#162942] select-none">
        {/* Sidebar Header */}
        <div
          className={`h-16 flex items-center border-b border-[#14253B] shrink-0 ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <button
            type="button"
            onClick={() => handleSelectRoute(allowedRoutes?.[0] ?? 'dashboard')}
            className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
          >
            <BrandLogo size={collapsed ? 28 : 34} className="shrink-0" />
            {!collapsed && (
              <div className="leading-none truncate">
                <div className="font-display font-extrabold text-[13px] tracking-wide text-white">
                  CV KURNIA
                </div>
                <div className="font-display font-semibold text-[11px] tracking-wide text-slate-300 mt-0.5">
                  AGUNG SENTOSA
                </div>
              </div>
            )}
          </button>

          {!isMobile && !collapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#102036] transition-colors cursor-pointer"
              title="Kecilkan sidebar"
              aria-label="Kecilkan sidebar"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#102036] transition-colors"
              aria-label="Tutup menu"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Expand button when collapsed */}
        {!isMobile && collapsed && (
          <div className="flex justify-center pt-3">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              className="p-2 rounded-lg text-slate-400 hover:text-amber-400 hover:bg-[#102036] transition-colors cursor-pointer"
              title="Lebarkan sidebar"
              aria-label="Lebarkan sidebar"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-0.5" aria-label="Menu utama">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            if (item.id === 'rab-group' && item.children) {
              const visibleChildren = item.children.filter((sub) => isRouteAllowed(sub.id));
              if (visibleChildren.length === 0) return null;
              return (
                <div key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      if (collapsed) {
                        setSidebarCollapsed(false);
                        setRabExpanded(true);
                      } else {
                        setRabExpanded((prev) => !prev);
                      }
                    }}
                    title={collapsed ? item.label : undefined}
                    className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] font-medium transition-colors cursor-pointer ${
                      isRabChildActive
                        ? 'text-amber-400 bg-[#102036]'
                        : 'text-slate-300 hover:text-white hover:bg-[#0F1E33]'
                    } ${collapsed ? 'justify-center px-2' : ''}`}
                  >
                    <Icon className="w-[17px] h-[17px] shrink-0" />
                    {!collapsed && (
                      <>
                        <span className="flex-1 text-left whitespace-nowrap truncate">
                          {item.label}
                        </span>
                        {rabExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                      </>
                    )}
                  </button>

                  {!collapsed && rabExpanded && (
                    <div className="ml-5 mt-0.5 pl-3.5 border-l border-[#1C3352] space-y-0.5">
                      {visibleChildren.map((sub) => {
                        const subActive = activeRoute === sub.id;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => handleSelectRoute(sub.id)}
                            className={`w-full text-left rounded-md px-2.5 py-2 text-[12.5px] transition-colors cursor-pointer whitespace-nowrap truncate ${
                              subActive
                                ? 'text-amber-400 font-semibold bg-[#132641]'
                                : 'text-slate-400 hover:text-slate-100 hover:bg-[#0E1C30]'
                            }`}
                          >
                            {sub.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            }

            if (!isRouteAllowed(item.id as NavRoute)) return null;
            const active = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectRoute(item.id as NavRoute)}
                title={collapsed ? item.label : undefined}
                className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'kas-active-nav text-white'
                    : 'text-slate-300 hover:text-white hover:bg-[#0F1E33]'
                } ${collapsed ? 'justify-center px-2' : ''}`}
              >
                <Icon className="w-[17px] h-[17px] shrink-0" />
                {!collapsed && (
                  <>
                    <span className="flex-1 text-left whitespace-nowrap truncate">
                      {item.label}
                    </span>
                    {item.hasChevron && !active && (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    )}
                  </>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom User Profile */}
        <div className="relative border-t border-[#14253B] p-2.5 shrink-0">
          {sidebarProfileOpen && !collapsed && (
            <div className="absolute bottom-[68px] left-2.5 right-2.5 rounded-lg bg-[#0D1E35] border border-[#243E61] shadow-xl p-1.5 z-30">
              <div className="px-2.5 py-1.5 border-b border-[#1A304E] mb-1">
                <div className="text-[12px] font-medium text-white truncate">{user.nama}</div>
                <div className="text-[11px] text-slate-400 truncate">{user.email}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSidebarProfileOpen(false);
                  onLogout();
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-[12px] text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Keluar ke Halaman Login
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              if (collapsed) {
                onLogout();
              } else {
                setSidebarProfileOpen((prev) => !prev);
              }
            }}
            title={collapsed ? `${user.nama} — Klik untuk keluar` : undefined}
            className={`w-full flex items-center gap-2.5 rounded-lg p-1.5 hover:bg-[#0F1F35] transition-colors cursor-pointer ${
              collapsed ? 'justify-center' : ''
            }`}
          >
            <div className="w-9 h-9 rounded-full bg-[#0E4A8C] border border-[#2674C8]/60 flex items-center justify-center text-xs font-bold text-white shrink-0">
              {user.inisial}
            </div>
            {!collapsed && (
              <>
                <div className="flex-1 min-w-0 text-left leading-tight">
                  <div className="text-[12.5px] font-semibold text-white truncate">
                    {user.nama}
                  </div>
                  <div className="text-[11px] text-sky-400 font-medium mt-0.5 truncate">
                    {user.jabatan}
                  </div>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </>
            )}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-[#060D19] text-slate-100 overflow-x-clip print:block print:min-h-0 print:bg-white print:text-black">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block print:hidden shrink-0 sticky top-0 h-screen transition-all duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[244px]'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex print:hidden"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-[260px] max-w-[85vw] h-full shadow-2xl">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header Bar */}
        <header className="sticky top-0 z-30 h-16 bg-[#071323]/95 backdrop-blur-sm border-b border-[#162942] px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 sm:gap-4 print:hidden">
          <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0 max-w-[520px]">
            <button
              type="button"
              onClick={() => {
                setNotifOpen(false);
                setProfileOpen(false);
                setSearchFocused(false);
                setMobileMenuOpen(true);
              }}
              className="lg:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-[#102036] transition-colors shrink-0"
              aria-label="Buka navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Global Search */}
            <div ref={searchRef} className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 sm:left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => {
                  setNotifOpen(false);
                  setProfileOpen(false);
                  setSearchFocused(true);
                }}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari proyek, fitur..."
                className="w-full h-9 pl-9 sm:pl-10 pr-7 sm:pr-8 rounded-lg bg-[#0A1829] border border-[#1E3552] text-[13px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]/80 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 sm:right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  aria-label="Hapus pencarian"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {searchFocused && searchQuery.trim().length > 0 && (
                <div className="fixed inset-x-3 top-[68px] sm:inset-x-auto sm:absolute sm:left-0 sm:right-0 sm:top-[44px] max-h-[calc(100dvh-84px)] overflow-y-auto overscroll-contain rounded-xl bg-[#0B182C] border border-[#243E61] shadow-2xl z-40">
                  {searchResults.length === 0 ? (
                    <div className="px-4 py-5 text-center text-xs text-slate-400">
                      Tidak ditemukan hasil untuk &ldquo;{searchQuery}&rdquo;
                    </div>
                  ) : (
                    <div className="py-1.5">
                      {searchResults.map((res) => (
                        <button
                          key={res.id}
                          type="button"
                          onClick={() => handleSelectRoute(res.route)}
                          className="w-full px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[#132642] text-left transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-[13px] font-medium text-white truncate">
                              {res.label}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {res.sub}
                            </div>
                          </div>
                          <span className="text-[10.5px] font-medium text-amber-400 shrink-0">
                            {res.kind}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Utilities */}
          <div className="flex items-center gap-1 sm:gap-2.5 shrink-0">
            <PWAInstallButton />
            {/* Notifications */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  setSearchFocused(false);
                  setNotifOpen((prev) => !prev);
                }}
                className="relative p-2 rounded-lg text-[#F59E0B] hover:bg-[#11223A] transition-colors cursor-pointer"
                aria-label="Notifikasi"
              >
                <Bell className="w-[18px] h-[18px]" />
                {unreadCount > 0 && (
                  <span className="absolute top-0.5 right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-400 text-[#110C04] text-[10px] font-bold flex items-center justify-center leading-none ring-2 ring-[#071323] tabular-nums">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="fixed inset-x-3 top-[68px] sm:inset-x-auto sm:absolute sm:right-0 sm:top-[46px] sm:w-[360px] max-h-[calc(100dvh-84px)] sm:max-h-[440px] flex flex-col rounded-xl bg-[#0B182C] border border-[#243E61] shadow-2xl overflow-hidden z-40">
                  <div className="px-4 py-3 border-b border-[#1A304E] flex items-center justify-between gap-2 shrink-0">
                    <span className="text-[13px] font-semibold text-white truncate">
                      Notifikasi ({unreadCount} baru)
                    </span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={onMarkAllNotificationsRead}
                        className="text-[11px] text-amber-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Tandai semua dibaca
                      </button>
                    )}
                  </div>
                  <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-[#152842]">
                    {notifications.length === 0 ? (
                      <div className="px-4 py-8 text-center">
                        <Bell className="w-7 h-7 text-slate-600 mx-auto mb-2" />
                        <p className="text-[12.5px] font-medium text-slate-300">
                          Belum ada notifikasi
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                          Peringatan stok menipis, request material, PO, deadline, dan aktivitas baru akan muncul di sini.
                        </p>
                      </div>
                    ) : (
                      notifications.map((n) => {
                        const dotCls =
                          n.level === 'critical'
                            ? 'bg-rose-400'
                            : n.level === 'warning'
                              ? 'bg-amber-400'
                              : n.level === 'success'
                                ? 'bg-emerald-400'
                                : 'bg-sky-400';
                        return (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              onMarkNotificationRead(n.id);
                              setNotifOpen(false);
                              onNavigate(n.targetRoute);
                            }}
                            className={`w-full px-3.5 sm:px-4 py-3 text-left hover:bg-[#11233D] transition-colors cursor-pointer ${
                              !n.dibaca ? 'bg-[#0F2038]/70' : 'opacity-75'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2 min-w-0">
                              <span className="flex items-start gap-2 min-w-0 flex-1">
                                <span
                                  className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                                    n.dibaca ? 'bg-slate-600' : dotCls
                                  }`}
                                />
                                <span className={`text-[12.5px] leading-snug break-words min-w-0 ${n.dibaca ? 'font-medium text-slate-300' : 'font-semibold text-white'}`}>
                                  {n.judul}
                                </span>
                              </span>
                              <span className="text-[10.5px] text-slate-400 whitespace-nowrap shrink-0 mt-0.5">
                                {n.waktu}
                              </span>
                            </div>
                            <p className="text-[11.5px] text-slate-400 mt-1 pl-4 leading-relaxed break-words">
                              {n.pesan}
                            </p>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* User Profile */}
            <div ref={profileRef} className="relative flex items-center gap-1 sm:gap-2.5 sm:pl-1">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-slate-100 text-[#0B1728] flex items-center justify-center text-xs font-extrabold shrink-0">
                {user.inisial}
              </div>
              <div className="hidden sm:block leading-tight">
                <div className="text-[13px] font-semibold text-white whitespace-nowrap">
                  {user.nama}
                </div>
                <div className="text-[11px] text-slate-400 whitespace-nowrap">
                  {user.jabatan}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setNotifOpen(false);
                  setSearchFocused(false);
                  setProfileOpen((prev) => !prev);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#11223A] transition-colors cursor-pointer"
                aria-label="Menu akun"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {profileOpen && (
                <div className="fixed right-3 top-[68px] w-[calc(100vw-24px)] max-w-[260px] sm:absolute sm:right-0 sm:top-[48px] sm:w-[240px] rounded-xl bg-[#0B182C] border border-[#243E61] shadow-2xl p-1.5 z-40">
                  <div className="px-3 py-2 border-b border-[#1A304E] mb-1">
                    <div className="text-[12.5px] font-semibold text-white truncate">
                      {user.nama}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">
                      {user.departemen}
                    </div>
                  </div>
                  {isRouteAllowed('users') && (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        onNavigate('users');
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[12.5px] text-slate-200 hover:bg-[#122642] transition-colors cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4 text-amber-400" />
                      Manajemen Pengguna
                    </button>
                  )}
                  {isRouteAllowed('documents') && (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        onNavigate('documents');
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[12.5px] text-slate-200 hover:bg-[#122642] transition-colors cursor-pointer"
                    >
                      <FolderOpen className="w-4 h-4 text-sky-400" />
                      Arsip Dokumen Proyek
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onLogout();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[12.5px] text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Keluar dari Sistem
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Sub-header Motto & Active Project Switcher Strip */}
        <div className="px-3 sm:px-4 lg:px-6 py-2 border-b border-[#102036] bg-[#060E1B] flex flex-wrap items-center justify-between gap-2 text-[11.5px] print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
            <span className="font-semibold text-[#F59E0B] tracking-wide truncate">
              CV KURNIA AGUNG SENTOSA
            </span>
            <span className="text-slate-500 hidden lg:inline">—</span>
            <span className="text-slate-400 italic truncate hidden lg:inline">
              &lsquo;Kelola Proyek, Optimalkan Sumber Daya, Raih Hasil Terbaik&rsquo;
            </span>
          </div>

          {/* Active Project Selector */}
          <div className="flex items-center gap-2 sm:gap-3 w-full sm:w-auto min-w-0">
            {readOnly && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-sky-300 whitespace-nowrap shrink-0">
                <Eye className="w-3.5 h-3.5 text-sky-400" />
                Mode Lihat Saja
              </span>
            )}
            <span className="text-[11px] text-slate-400 whitespace-nowrap hidden sm:inline">
              Proyek Aktif:
            </span>
            {projects.length > 0 ? (
              <div className="relative flex items-center flex-1 sm:flex-none min-w-0">
                <Building2 className="w-3.5 h-3.5 text-amber-400 absolute left-2.5 pointer-events-none" />
                <select
                  aria-label="Pilih proyek aktif"
                  value={activeProjectId ?? projects[0].id}
                  onChange={(e) => onSelectProject(e.target.value)}
                  className="w-full sm:w-auto h-8 pl-8 pr-7 rounded-lg bg-[#0A1829] border border-[#243E61] hover:border-amber-400/70 focus:border-[#E8831A] focus:outline-none text-xs font-semibold text-white cursor-pointer sm:max-w-[320px] truncate transition-colors"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id} className="bg-[#0A1829] text-white">
                      {p.kode ? `${p.kode} — ${p.nama}` : p.nama}
                    </option>
                  ))}
                </select>
              </div>
            ) : canCreateProject && isRouteAllowed('proyek') ? (
              <button
                type="button"
                onClick={() => onNavigate('proyek')}
                className="h-8 px-3 rounded-lg bg-[#0A1829] border border-dashed border-[#2A4970] text-[11.5px] font-medium text-amber-300 hover:border-amber-400 cursor-pointer whitespace-nowrap"
              >
                + Buat Proyek Pertama
              </button>
            ) : null}
          </div>
        </div>

        {/* Active View Viewport */}
        <main className="flex-1 p-3 sm:p-4 lg:p-6 min-w-0 print:p-0">{children}</main>
      </div>
      <OfflineIndicator />
    </div>
  );
}
