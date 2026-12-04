import { useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import {
  Bell, Boxes, ChevronRight, LayoutDashboard,
  LogOut, Menu, Network, PackagePlus, Pill, Search, ShieldAlert,
  Sparkles, Thermometer, Timer,
} from 'lucide-react';
import api from './api/client';
import './App.css';
import AuthPage from './pages/AuthPage';
import Dashboard from './pages/Dashboard';
import InventoryPage from './pages/InventoryPage';
import DrugTracePage from './pages/DrugTracePage';
import ExpiryPage from './pages/ExpiryPage';
import CopilotPage from './pages/CopilotPage';
import StoragePage from './pages/StoragePage';
import NetworkPage from './pages/NetworkPage';

export type Page = 'dashboard' | 'inventory' | 'drugtrace' | 'expiry' | 'copilot' | 'storage' | 'network';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, group: 'Workspace' },
  { id: 'inventory', label: 'Inventory', icon: Boxes, group: 'Workspace' },
  { id: 'drugtrace', label: 'Recall monitor', icon: ShieldAlert, group: 'Safety & compliance' },
  { id: 'expiry', label: 'Expiry intelligence', icon: Timer, group: 'Safety & compliance' },
  { id: 'storage', label: 'Cold chain', icon: Thermometer, group: 'Operations' },
  { id: 'network', label: 'Pharmacy network', icon: Network, group: 'Operations' },
  { id: 'copilot', label: 'AI Copilot', icon: Sparkles, group: 'Operations' },
] as const;

interface Profile {
  fullName: string;
  email: string;
  pharmacyName?: string | null;
  roles?: string[];
}

function App() {
  const [page, setPage] = useState<Page>('dashboard');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [authenticated, setAuthenticated] = useState<boolean | null>(
    () => localStorage.getItem('pharmaguard_token') ? null : false,
  );
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const token = localStorage.getItem('pharmaguard_token');
    if (!token) return;
    let active = true;
    api.get('/auth/me').then((response) => {
      if (!active) return;
      setProfile(response.data?.data ?? null);
      setAuthenticated(true);
    }).catch((error: unknown) => {
      if (!active) return;
      if (isAxiosError(error) && error.response?.status === 401) {
        localStorage.removeItem('pharmaguard_token');
      }
      setAuthenticated(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
        setSearchOpen(true);
      }
      if (event.key === 'Escape') {
        setSearchOpen(false);
        setNotificationsOpen(false);
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (authenticated === null) {
    return <main className="app-loading"><span className="loading-mark"><Pill size={21} /></span>Securing your workspace…</main>;
  }
  if (!authenticated) {
    return <AuthPage onAuthenticated={(user) => { setProfile(user); setAuthenticated(true); }} />;
  }

  const currentPage = NAV_ITEMS.find((item) => item.id === page);
  const matchingPages = NAV_ITEMS.filter((item) => item.label.toLowerCase().includes(search.trim().toLowerCase()));
  const navigate = (nextPage: Page) => {
    setPage(nextPage);
    setMobileOpen(false);
    setSearch('');
    setSearchOpen(false);
    setNotificationsOpen(false);
  };
  const initials = (profile?.fullName ?? 'Pharmacy').split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  const roleLabel = profile?.roles?.[0]?.replace('ROLE_', '').replaceAll('_', ' ') ?? 'PHARMACY TEAM';

  const renderPage = () => {
    switch (page) {
      case 'dashboard': return <Dashboard onNavigate={navigate} pharmacyName={profile?.pharmacyName ?? 'Your pharmacy'} />;
      case 'inventory': return <InventoryPage />;
      case 'drugtrace': return <DrugTracePage />;
      case 'expiry': return <ExpiryPage />;
      case 'storage': return <StoragePage />;
      case 'network': return <NetworkPage />;
      case 'copilot': return <CopilotPage />;
      default: return <Dashboard onNavigate={navigate} pharmacyName={profile?.pharmacyName ?? 'Your pharmacy'} />;
    }
  };

  return (
    <div className="app-shell">
      <button className={`mobile-scrim ${mobileOpen ? 'is-visible' : ''}`} onClick={() => setMobileOpen(false)} aria-label="Close navigation" />
      <aside className={`sidebar ${mobileOpen ? 'is-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><Pill size={22} strokeWidth={2.2} /></div>
          <div>
            <div className="brand-name">PharmaGuard</div>
            <div className="brand-subtitle">Care, in control</div>
          </div>
        </div>

        {(['Workspace', 'Safety & compliance', 'Operations'] as const).map((group) => (
          <section key={group}>
            <div className="nav-label">{group}</div>
            <nav className="nav-list" aria-label={group}>
              {NAV_ITEMS.filter((item) => item.group === group).map(({ id, label, icon: Icon }) => (
                <button key={id} className={`nav-item ${page === id ? 'is-active' : ''}`} onClick={() => navigate(id)}>
                  <Icon size={17} strokeWidth={1.8} />
                  <span>{label}</span>
                  {page === id && <ChevronRight className="nav-chevron" size={14} />}
                </button>
              ))}
            </nav>
          </section>
        ))}

        <div className="sidebar-spacer" />
        <div className="sidebar-status"><span className="status-dot" /> Pharmacy workspace secured</div>
        <div className="sidebar-account">
          <div className="avatar">{initials}</div>
          <div className="account-copy">
            <div className="account-name">{profile?.fullName ?? 'Pharmacy team'}</div>
            <div className="account-role">{roleLabel}</div>
          </div>
          <button
            className="signout-button"
            title="Sign out"
            aria-label="Sign out"
            onClick={() => {
              localStorage.removeItem('pharmaguard_token');
              setProfile(null);
              setAuthenticated(false);
            }}
          >
            <LogOut size={15} />
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu-button" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
              <Menu size={18} />
            </button>
            <div className="breadcrumb"><span>Workspace</span><ChevronRight size={13} /><strong>{currentPage?.label}</strong></div>
          </div>
          <div className="topbar-right">
            <div className="header-search">
              <Search size={15} />
              <input
                ref={searchRef}
                value={search}
                onChange={(event) => { setSearch(event.target.value); setSearchOpen(true); }}
                onFocus={() => setSearchOpen(true)}
                onBlur={() => window.setTimeout(() => setSearchOpen(false), 140)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && matchingPages[0]) navigate(matchingPages[0].id);
                }}
                placeholder="Jump to a module…"
                aria-label="Search modules"
              />
              <span className="search-shortcut">Ctrl K</span>
              {searchOpen && search.trim() && (
                <div className="search-results">
                  <div className="popover-title">Modules</div>
                  {matchingPages.length ? matchingPages.map(({ id, label, icon: Icon }) => (
                    <button key={id} onMouseDown={(event) => event.preventDefault()} onClick={() => navigate(id)}>
                      <Icon size={15} />{label}<ChevronRight size={13} style={{ marginLeft: 'auto' }} />
                    </button>
                  )) : <div className="search-no-results">No matching modules</div>}
                </div>
              )}
            </div>
            <div className="top-action-wrap">
              <button
                className="icon-button"
                aria-label="Open quick links"
                aria-expanded={notificationsOpen}
                onClick={() => setNotificationsOpen((open) => !open)}
              >
                <Bell size={16} /><span className="notification-dot" />
              </button>
              {notificationsOpen && (
                <div className="notification-popover">
                  <div className="popover-title">Quick review</div>
                  <button onClick={() => navigate('expiry')}><Timer size={15} />Expiry intelligence<ChevronRight size={13} style={{ marginLeft: 'auto' }} /></button>
                  <button onClick={() => navigate('drugtrace')}><ShieldAlert size={15} />Recall monitor<ChevronRight size={13} style={{ marginLeft: 'auto' }} /></button>
                  <button onClick={() => navigate('storage')}><Thermometer size={15} />Cold-chain logs<ChevronRight size={13} style={{ marginLeft: 'auto' }} /></button>
                </div>
              )}
            </div>
            <button className="primary-button topbar-cta" onClick={() => navigate('inventory')}>
              <PackagePlus size={15} /> Add stock
            </button>
          </div>
        </header>
        <main className="content-area" key={page}>
          {renderPage()}
        </main>
      </div>
    </div>
  );
}

export default App;
