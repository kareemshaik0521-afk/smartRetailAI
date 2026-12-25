import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Package,
  Warehouse,
  TrendingUp,
  Sparkles,
  Megaphone,
  BarChart3,
  Database,
  Settings,
  Search,
  Bell,
  Menu,
  X,
  LogOut,
  LogIn,
  AlertTriangle,
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { AuthModal } from '../components/AuthModal';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/customers', label: 'Customers', icon: Users },
  { to: '/products', label: 'Products', icon: Package },
  { to: '/inventory', label: 'Inventory', icon: Warehouse },
  { to: '/forecasting', label: 'Demand Forecasting', icon: TrendingUp },
  { to: '/recommendations', label: 'AI Recommendations', icon: Sparkles },
  { to: '/campaigns', label: 'Campaign Management', icon: Megaphone },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/data', label: 'Data Management', icon: Database },
  { to: '/settings', label: 'Settings', icon: Settings },
];

interface AlertItem {
  productId: number;
  productName: string;
  alertType: string;
  severity: string;
  availableStock: number;
  predictedDemand30d: number;
}

interface SearchHit {
  type: 'product' | 'customer';
  id: number;
  label: string;
  sublabel: string;
}

export function DashboardLayout({ children }: { children: ReactNode }) {
  const { user, openAuthModal, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searchFocused, setSearchFocused] = useState(false);

  useEffect(() => {
    api
      .get<{ alerts: AlertItem[] }>('/inventory/alerts')
      .then((res) => setAlerts(res.data.alerts.slice(0, 8)))
      .catch(() => {});
  }, [location.pathname]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchHits([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const [prodRes, custRes] = await Promise.all([
          api.get<{ products: Array<{ id: number; name: string; sku: string; category: string }> }>(
            `/products?search=${encodeURIComponent(q)}`
          ),
          api.get<{ customers: Array<{ id: number; name: string; external_id: string; segment_name: string }> }>(
            `/customers?search=${encodeURIComponent(q)}`
          ),
        ]);
        const hits: SearchHit[] = [
          ...prodRes.data.products.slice(0, 4).map((p) => ({
            type: 'product' as const,
            id: p.id,
            label: p.name,
            sublabel: `${p.sku} · ${p.category}`,
          })),
          ...custRes.data.customers.slice(0, 4).map((c) => ({
            type: 'customer' as const,
            id: c.id,
            label: c.name,
            sublabel: `${c.external_id} · ${c.segment_name}`,
          })),
        ];
        setSearchHits(hits);
      } catch {
        setSearchHits([]);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const currentNav =
    NAV_ITEMS.find((item) =>
      item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to)
    ) ?? NAV_ITEMS[0];

  const todayFormatted = new Date().toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white z-30">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white font-bold text-sm">
            SR
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap">
              SmartRetail AI
            </div>
            <div className="text-[11px] text-slate-500 whitespace-nowrap truncate">
              Promotion &amp; Inventory
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 text-xs text-slate-500">
          <div className="font-medium text-slate-700">Decision Support Engine</div>
          <div className="mt-0.5">K-Means · Random Forest · Apriori</div>
        </div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/35"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 flex w-64 flex-col bg-white border-r border-slate-200">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
              <span className="text-sm font-bold text-slate-900">SmartRetail AI</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
                        isActive
                          ? 'bg-indigo-50 text-indigo-700'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400">SmartRetail AI</span>
              <span className="text-slate-300">/</span>
              <span className="font-semibold text-slate-900 truncate">
                {currentNav.label}
              </span>
            </div>
          </div>

          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              placeholder="Search products, SKUs, or customers..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
            />
            {searchFocused && searchHits.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 rounded-lg border border-slate-200 bg-white py-1.5 shadow-lg z-40">
                {searchHits.map((hit) => (
                  <button
                    key={`${hit.type}-${hit.id}`}
                    type="button"
                    onMouseDown={() => {
                      setSearchQuery('');
                      setSearchHits([]);
                      navigate(
                        hit.type === 'product'
                          ? `/products/${hit.id}`
                          : `/customers/${hit.id}`
                      );
                    }}
                    className="flex w-full items-center justify-between px-3.5 py-2 text-left text-xs hover:bg-slate-50"
                  >
                    <div>
                      <div className="font-medium text-slate-900">{hit.label}</div>
                      <div className="text-slate-500">{hit.sublabel}</div>
                    </div>
                    <span className="text-[11px] font-medium text-indigo-600 capitalize">
                      {hit.type}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Utilities */}
          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden xl:inline text-xs text-slate-500 tabular-nums whitespace-nowrap">
              {todayFormatted}
            </span>

            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                aria-label="View inventory and promotion alerts"
              >
                <Bell className="h-4 w-4" />
                {alerts.length > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white tabular-nums">
                    {alerts.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-full mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-lg z-40">
                  <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
                    <span className="text-xs font-semibold text-slate-900">
                      Active Inventory Alerts
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        navigate('/inventory');
                      }}
                      className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
                    >
                      View all
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {alerts.length === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-slate-500">
                        No active inventory alerts.
                      </div>
                    ) : (
                      alerts.map((a) => (
                        <button
                          key={`${a.productId}-${a.alertType}`}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            navigate(`/products/${a.productId}`);
                          }}
                          className="flex w-full items-start gap-2.5 px-4 py-2.5 text-left hover:bg-slate-50"
                        >
                          <AlertTriangle
                            className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                              a.severity === 'critical'
                                ? 'text-red-600'
                                : a.severity === 'warning'
                                ? 'text-amber-600'
                                : 'text-indigo-600'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-900 truncate">
                              {a.alertType}: {a.productName}
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              Stock {a.availableStock} · Forecast {Math.round(a.predictedDemand30d)} units
                            </div>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* User Profile / Sign In */}
            {user ? (
              <div className="flex items-center gap-2.5 pl-1 border-l border-slate-200">
                <img
                  src={`${import.meta.env.BASE_URL}src/assets/images/avatar_retail_analyst_1797316062815.jpg`}
                  alt={user.name}
                  referrerPolicy="no-referrer"
                  className="h-8 w-8 rounded-full object-cover border border-slate-200"
                />
                <div className="hidden md:block leading-tight">
                  <div className="text-xs font-semibold text-slate-900">{user.name}</div>
                  <div className="text-[11px] text-slate-500 capitalize">{user.role}</div>
                </div>
                <button
                  type="button"
                  onClick={logout}
                  title="Sign out"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700 whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      <AuthModal />
    </div>
  );
}
