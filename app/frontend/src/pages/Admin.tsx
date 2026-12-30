import '@/i18n/adminTranslations'; // staff UI words (loaded only with this page)
import AppearanceControls from '@/components/AppearanceControls';
import { useLanguage } from '@/contexts/LanguageContext';
import { Component, type ReactNode, useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Shield, Lock, Loader2, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { apiUrl } from '@/lib/config';
import { DesktopSidebar, MobileDrawer, MobileHeader, getTabLabel, resolveAdminTab } from '@/components/AdminSidebar';
import AdminNews from './AdminNews';
import AdminDistrictNews from './AdminDistrictNews';
import AdminComplaints from './AdminComplaints';
import AdminAnnouncements from './AdminAnnouncements';
import AdminRealEstate from './AdminRealEstate';
import AdminJobs from './AdminJobs';
import AdminMasters from './AdminMasters';
import AdminSalons from './AdminSalons';
import AdminDirectory from './AdminDirectory';
import AdminBanners from './AdminBanners';
import AdminPartnerProfiles from './AdminPartnerProfiles';
import AdminCategories from './AdminCategories';
import AdminDamAlem from './AdminDamAlem';
import AdminInspectors from './AdminInspectors';
import AdminStats from './AdminStats';
import AdminAnalytics from './AdminAnalytics';
import AdminHistory from './AdminHistory';
import AdminTransport from './AdminTransport';
import AdminTaxi from './AdminTaxi';
import AdminLogistics from './AdminLogistics';
import AdminParkPoints from './AdminParkPoints';
import AdminParkOrders from './AdminParkOrders';
import AdminAccountSettings from './AdminAccountSettings';
import AdminGastronom from './AdminGastronom';
import AdminVolna from './AdminVolna';
import AdminProrab from './AdminProrab';
import AdminPharmacy from './AdminPharmacy';
import AdminSupport from './AdminSupport';
import AdminSeasonal from './AdminSeasonal';
import AdminContest from './AdminContest';
import AdminPush from './AdminPush';
import AdminPaidServices from './AdminPaidServices';
import AdminSurveys from './AdminSurveys';
import AdminModules from './AdminModules';
import AdminDashboard from './AdminDashboard';
import AdminBusinessPartners from './AdminBusinessPartners';
import { AdminSummaryProvider, useAdminSummary } from '@/hooks/useAdminSummary';
import { initAdminPushNotifications } from '@/lib/adminPushNotifications';

// JWT token key in localStorage (persists across tabs and browser restarts)
const SESSION_KEY = '_sp924_token';

interface LoginResponse {
  success: boolean;
  message: string;
  token: string;
  jwt_token?: string;
  remaining_attempts: number;
}

function AdminLogin({ onLogin }: { onLogin: (token: string) => void }) {
  const { t: adminT } = useLanguage();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [remainingAttempts, setRemainingAttempts] = useState<number | null>(null);
  const [isLocked, setIsLocked] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) {
      setError(adminT("admin.ui.0000"));
      return;
    }

    setLoading(true);
    setError('');

    try {
      const resp = await fetch(apiUrl('/api/v1/admin-auth/login'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'App-Host': globalThis?.window?.location?.origin ?? '',
        },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });

      const result: LoginResponse = await resp.json();

      if (result.success && result.token) {
        localStorage.setItem(SESSION_KEY, result.token);
        localStorage.setItem('token', result.token);
        onLogin(result.token);
      } else {
        setError(result.message || adminT("admin.ui.0001"));
        setRemainingAttempts(result.remaining_attempts);
        if (result.remaining_attempts === 0) {
          setIsLocked(true);
        }
      }
    } catch (err: any) {
      console.error('[Admin Login] Error:', err);
      setError(err?.message || adminT("admin.ui.0002"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F19] flex items-center justify-center p-4 transition-colors">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <div className="flex justify-end"><AppearanceControls /></div>
          <div className="mx-auto w-14 h-14 bg-slate-800 rounded-xl flex items-center justify-center mb-3">
            <Shield className="h-7 w-7 text-white" />
          </div>
          <CardTitle className="text-xl">{adminT("admin.ui.0003")}</CardTitle>
          <p className="text-sm text-gray-500 mt-1">{adminT("admin.ui.0004")}</p>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="text-sm font-medium text-gray-700 mb-1.5 block">{adminT("admin.ui.0005")}</label>
              <Input
                type="text"
                placeholder={adminT("admin.ui.0006")}
                value={username}
                onChange={(e) => { setUsername(e.target.value); setError(''); }}
                autoComplete="username"
                disabled={isLocked}
                autoFocus
              />
            </div>

            <div>
              <label className="text-sm font-medium text-gray-700 mb-1.5 block">{adminT("admin.ui.0007")}</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <Input
                  type={showPassword ? 'text' : 'password'}
                  placeholder={adminT("admin.ui.0008")}
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setError(''); }}
                  className="pl-10 pr-10"
                  autoComplete="current-password"
                  disabled={isLocked}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg">
                <AlertCircle className="w-4 h-4 text-red-500 mt-0.5 flex-shrink-0" />
                <div>
                  <p className="text-red-700 text-sm">{error}</p>
                  {remainingAttempts !== null && remainingAttempts > 0 && (
                    <p className="text-red-500 text-xs mt-1">
                      {adminT("admin.ui.0009")} {remainingAttempts}
                    </p>
                  )}
                </div>
              </div>
            )}

            {isLocked && (
              <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                <AlertCircle className="w-4 h-4 text-amber-500 mt-0.5 flex-shrink-0" />
                <p className="text-amber-700 text-sm">
                  {adminT("admin.ui.0010")} </p>
              </div>
            )}

            <Button
              type="submit"
              className="w-full bg-slate-800 hover:bg-slate-900 text-white"
              disabled={loading || isLocked}
            >
              {loading ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Lock className="w-4 h-4 mr-2" />
              )}
              {adminT("admin.ui.0011")} </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export default function AdminPanel() {
  const { t: adminT } = useLanguage();

  const [isAuth, setIsAuth] = useState(false);
  const [sessionToken, setSessionToken] = useState('');
  const [verifying, setVerifying] = useState(true);
  const [sessionError, setSessionError] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const requestedTab = searchParams.get('tab') || (searchParams.get('section') === 'food-orders' ? 'food-orders' : 'dashboard');
  const activeTab = resolveAdminTab(requestedTab).tab;
  useEffect(() => {
    const target = resolveAdminTab(requestedTab);
    if (requestedTab !== target.tab) {
      const next = new URLSearchParams(searchParams);
      next.set('tab', target.tab);
      if (target.section) next.set('section', target.section);
      setSearchParams(next, { replace: true });
    }
  }, [requestedTab, searchParams, setSearchParams]);

  const verifySession = useCallback(async () => {
    setVerifying(true);
    setSessionError(false);
    const token = localStorage.getItem(SESSION_KEY);
    if (!token) {
      setVerifying(false);
      return;
    }

    try {
      const resp = await fetch(apiUrl('/api/v1/admin-auth/verify-session'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
          'App-Host': globalThis?.window?.location?.origin ?? '',
        },
      });
      if (!resp.ok && resp.status !== 401 && resp.status !== 403) throw new Error('Session check failed');
      const result: { valid: boolean; username: string; jwt_token?: string } = await resp.json();
      if (result.valid) {
        setIsAuth(true);
        setSessionToken(result.jwt_token || token);
        if (result.jwt_token) {
          localStorage.setItem(SESSION_KEY, result.jwt_token);
          localStorage.setItem('token', result.jwt_token);
        }
      } else {
        localStorage.removeItem(SESSION_KEY);
        localStorage.removeItem('token');
      }
    } catch {
      setSessionError(true);
    } finally {
      setVerifying(false);
    }
  }, []);

  useEffect(() => {
    verifySession();
  }, [verifySession]);

  const handleLogin = (token: string) => {
    setSessionToken(token);
    setIsAuth(true);
  };

  const handleLogout = async () => {
    try {
      await fetch(apiUrl('/api/v1/admin-auth/logout'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${sessionToken}`,
          'App-Host': globalThis?.window?.location?.origin ?? '',
        },
      });
    } catch {
      // Ignore errors on logout
    }
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem('token');
    localStorage.removeItem('admin_auth');
    setIsAuth(false);
    setSessionToken('');
  };

  const setTab = (tab: string) => {
    const target = resolveAdminTab(tab);
    setSearchParams(target.section ? { tab: target.tab, section: target.section } : { tab: target.tab });
  };

  if (verifying) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="w-8 h-8 animate-spin text-slate-500 mx-auto mb-3" />
          <p className="text-sm text-gray-500">{adminT("admin.ui.0012")}</p>
        </div>
      </div>
    );
  }

  if (sessionError) return <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4"><div role="alert" className="max-w-sm rounded-xl border bg-white p-6 space-y-4"><p>{adminT("admin.ui.0013")}</p><Button onClick={() => void verifySession()}>{adminT("admin.ui.0014")}</Button></div></div>;

  if (!isAuth) {
    return <AdminLogin onLogin={handleLogin} />;
  }

  return (
    <AdminSummaryProvider>
      <AdminPanelContent
        activeTab={activeTab}
        setTab={setTab}
        mobileMenuOpen={mobileMenuOpen}
        setMobileMenuOpen={setMobileMenuOpen}
        handleLogout={handleLogout}
      />
    </AdminSummaryProvider>
  );
}

function AdminPanelContent({
  activeTab,
  setTab,
  mobileMenuOpen,
  setMobileMenuOpen,
  handleLogout,
}: {
  activeTab: string;
  setTab: (tab: string) => void;
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (open: boolean) => void;
  handleLogout: () => void;
}) {
  const { t: adminT } = useLanguage();

  const { summary } = useAdminSummary();

  useEffect(() => {
    void initAdminPushNotifications();
  }, []);

  const renderContent = () => {
    switch (activeTab) {
      case 'dashboard': return <AdminDashboard onNavigate={setTab} />;
      case 'modules': return <AdminModules />;
      case 'stats': return <AdminStats />;
      case 'analytics': return <AdminAnalytics />;
      case 'categories': return <AdminCategories />;
      case 'news': return <AdminNews />;
      case 'district-news': return <AdminDistrictNews />;
      case 'complaints': return <AdminComplaints />;
      case 'announcements': return <AdminAnnouncements />;
      case 'real-estate': return <AdminRealEstate />;
      case 'jobs': return <AdminJobs />;
      case 'master-requests': return <AdminMasters section="requests" />;
      case 'become-master': return <AdminMasters section="become" />;
      case 'masters': return <AdminMasters section="catalog" />;
      case 'salons': return <AdminSalons />;
      case 'directory': return <AdminDirectory />;
      case 'inspectors': return <AdminInspectors />;
      case 'banners': return <AdminBanners />;
      case 'history': return <AdminHistory />;
      case 'dam-alem': return <AdminDamAlem />;
      case 'park-points': return <AdminParkPoints />;
      case 'park-orders': return <AdminParkOrders />;
      case 'transport': return <AdminTransport />;
      case 'taxi': return <AdminTaxi />;
      case 'logistics': return <AdminLogistics />;
      case 'account-settings': return <AdminAccountSettings />;
      case 'partners-gastronom': return <AdminGastronom />;
      case 'partners-business': return <><AdminPartnerProfiles /><AdminBusinessPartners /></>;
      case 'partners-volna': return <AdminVolna />;
      case 'partners-prorab': return <AdminProrab />;
      case 'partners-pharmacy': return <AdminPharmacy />;
      case 'support': return <AdminSupport />;
      case 'seasonal': return <AdminSeasonal />;
      case 'contest': return <AdminContest />;
      case 'push': return <AdminPush />;
      case 'payments': return <AdminPaidServices />;
      case 'surveys': return <AdminSurveys />;
      default: return <AdminDashboard onNavigate={setTab} />;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <DesktopSidebar
        activeTab={activeTab}
        onTabChange={setTab}
        onLogout={handleLogout}
        summary={summary}
      />

      {/* Mobile Drawer */}
      <MobileDrawer
        isOpen={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        activeTab={activeTab}
        onTabChange={setTab}
        onLogout={handleLogout}
        summary={summary}
      />

      {/* Main Content */}
      <main className="flex-1 min-w-0 md:ml-60">
        {/* Mobile Header with Burger */}
        <MobileHeader
          activeTab={activeTab}
          onMenuOpen={() => setMobileMenuOpen(true)}
          onLogout={handleLogout}
          pendingTotal={summary?.total_pending ?? 0}
        />

        {/* Desktop Header */}
        <div className="hidden md:flex px-6 py-4 border-b border-gray-200 bg-white items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-bold text-gray-900">{getTabLabel(activeTab, adminT)}</h1>
          </div>
          {(summary?.total_pending ?? 0) > 0 && (
            <span className="text-sm text-red-600 font-medium">
              {summary!.total_pending} {adminT("admin.ui.0015")} </span>
          )}
        </div>

        <div className={`p-3 sm:p-4 md:p-6 ${activeTab === 'partners-alem-food' || activeTab === 'partners-gastronom' || activeTab === 'partners-volna' || activeTab === 'partners-prorab' || activeTab === 'partners-pharmacy' ? 'pb-24 md:pb-6' : ''}`}>
          <AdminSectionBoundary key={activeTab}>{renderContent()}</AdminSectionBoundary>
        </div>

        {/* Admin Footer — desktop only */}
        <div className="hidden md:block bg-white border-t border-gray-100 py-3 text-center">
          <p className="text-[11px] text-gray-500 dark:text-gray-400">{adminT("admin.ui.0016")}</p>
        </div>
      </main>
    </div>
  );
}

class AdminSectionBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <AdminSectionError />;
    return this.props.children;
  }
}

function AdminSectionError() {
  const { t: adminT } = useLanguage();
  return <div role="alert" className="rounded-xl border bg-white p-5 space-y-3"><p>{adminT("admin.ui.0017")}</p><Button onClick={() => window.location.reload()}>{adminT("admin.ui.0018")}</Button></div>;
}
