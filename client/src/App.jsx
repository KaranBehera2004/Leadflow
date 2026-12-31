import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ban, Lock, LogOut, RefreshCw, SearchX } from 'lucide-react';
import { api, getBusinessId, hasToken, onSessionExpired, setBusinessId, setToken } from './lib/api';
import { AppContext, ConfirmProvider, ToastProvider, useToast } from './lib/context';
import { applyAccent } from './lib/meta';
import { mobileNumber } from './lib/phone';
import { approvalOff } from './lib/quotation';
import { navigate, useRoute } from './lib/router';
import MyProfile from './components/MyProfile';
import { NoWorkspace, Sidebar, Topbar, catalogNavLabel } from './components/Shell';
import { Button, EmptyState, Spinner } from './components/ui';
import Login from './pages/Login';
import PasswordReset from './pages/PasswordReset';
import Dashboard from './pages/Dashboard';
import Leads from './pages/Leads';
import FollowUps from './pages/FollowUps';
import Customers from './pages/Customers';
import CatalogPage from './pages/CatalogPage';
import Team from './pages/Team';
import Discounts from './pages/Discounts';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import QuotationStudio from './pages/QuotationStudio';
import Quotations from './pages/Quotations';
import QuotationDesign from './pages/QuotationDesign';
import LeadComposer from './pages/LeadComposer';
import PlatformOverview from './pages/admin/PlatformOverview';
import Businesses from './pages/admin/Businesses';
import PlatformSettings from './pages/admin/PlatformSettings';
import DeletedLeads from './pages/admin/DeletedLeads';

const DEFAULT_PLATFORM = { appName: 'LeadFlow', accent: 'ember' };
// The button in the email about a new lead (server lib/leadEmail.js) opens #/leads/<id>?business=<id>.
const onLeadLink = () => /^#\/leads\/[a-f0-9]{24}/.test(window.location.hash);
const readCached = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; }
};

export default function App() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <Root />
      </ConfirmProvider>
    </ToastProvider>
  );
}

function Blocked({ icon, title, text, action }) {
  return <div className="blocked"><EmptyState icon={icon} title={title} text={text} action={action} /></div>;
}

function Root() {
  const toast = useToast();
  const route = useRoute();
  const mainRef = useRef(null);
  // A new page starts at the top. On wide screens the page scrolls inside .main, on phones the window does.
  const pageKey = route.page === 'admin' ? `admin/${route.id}` : route.page;
  useEffect(() => {
    mainRef.current?.scrollTo?.({ top: 0 });
    window.scrollTo?.({ top: 0 });
  }, [pageKey]);
  const [user, setUserState] = useState(() => (hasToken() ? readCached('flowdesk_user', null) : null));
  const [platform, setPlatformState] = useState(() => readCached('flowdesk_platform', DEFAULT_PLATFORM));
  const [businesses, setBusinesses] = useState([]);
  const [workspace, setWorkspace] = useState(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceError, setWorkspaceError] = useState(null);
  const [booting, setBooting] = useState(Boolean(user));
  const [navOpen, setNavOpen] = useState(false);
  const [composer, setComposer] = useState(null);
  const [resetEmail, setResetEmail] = useState(''); // whose password was just changed, for the sign-in page
  const [dataVersion, setDataVersion] = useState(0);

  const setUser = useCallback((next) => {
    setUserState(next);
    if (next) localStorage.setItem('flowdesk_user', JSON.stringify(next));
    else localStorage.removeItem('flowdesk_user');
  }, []);
  const setPlatform = useCallback((next) => {
    setPlatformState(next);
    localStorage.setItem('flowdesk_platform', JSON.stringify(next));
  }, []);

  useEffect(() => { applyAccent(platform.accent); }, [platform.accent]);

  // keepPlace: the address stays, so signing in again opens the lead that a link was for.
  const signOut = useCallback((message, keepPlace = false) => {
    setToken('');
    setBusinessId('');
    setUser(null);
    setWorkspace(null);
    setBusinesses([]);
    setComposer(null);
    if (!keepPlace) navigate('/', { replace: true });
    if (typeof message === 'string' && message) toast(message, 'info');
  }, [setUser, toast]);

  useEffect(() => onSessionExpired((message) => signOut(message || 'Your session ended. Please sign in again.', onLeadLink())), [signOut]);

  const loadWorkspace = useCallback(async () => {
    setWorkspaceLoading(true);
    setWorkspaceError(null);
    try {
      setWorkspace(await api.settings.get());
    } catch (error) {
      setWorkspace(null);
      setWorkspaceError(error);
    } finally {
      setWorkspaceLoading(false);
    }
  }, []);

  // Quotation approval can be switched while someone works. Every lead comes with the rule as it is now (server
  // lib/access.js approvalNow), and when this screen still has the one from before, the business is loaded again.
  const known = useRef(null);
  known.current = workspace;
  const noteApproval = useCallback((approval) => {
    if (!approval || !known.current) return;
    const { business: shown, permissions: may } = known.current;
    if (approval.needed !== may.quotationNeedsApproval || approval.off !== approvalOff(shown)) loadWorkspace();
  }, [loadWorkspace]);

  const refreshBusinesses = useCallback(async () => {
    const result = await api.businesses.list();
    setBusinesses(result.businesses);
    return result.businesses;
  }, []);

  // On sign-in or reload: who this is, the branding, and the business to work in.
  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const me = await api.me();
        if (cancelled) return;
        setUser(me.user);
        setPlatform(me.platform);
        if (me.user.role === 'super_admin') {
          const list = await refreshBusinesses();
          // A link from an email names its business, as a Super Admin works in several.
          const chosen = [route.query.business, getBusinessId()].find((id) => list.some((business) => business._id === id));
          setBusinessId(chosen);
          if (chosen) await loadWorkspace();
        } else {
          setBusinessId('');
          await loadWorkspace();
        }
      } catch (error) {
        if (!cancelled && error.status !== 401) setWorkspaceError(error);
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (user && !route.page) navigate(user.role === 'super_admin' && !getBusinessId() ? '/admin' : '/dashboard', { replace: true });
  }, [user, route.page]);

  const selectWorkspace = useCallback(async (id) => {
    setBusinessId(id);
    setComposer(null);
    await loadWorkspace();
    setDataVersion((version) => version + 1);
    if (!window.location.hash.startsWith('#/') || window.location.hash.startsWith('#/admin')) navigate('/dashboard');
  }, [loadWorkspace]);

  const onSignedIn = (result) => {
    setToken(result.token);
    setBooting(true);
    setUser(result.user);
    if (!onLeadLink()) navigate(result.user.role === 'super_admin' ? '/admin' : '/dashboard', { replace: true });
  };

  const business = workspace?.business || null;
  const permissions = workspace?.permissions || null;

  const value = useMemo(() => ({
    user,
    setUser,
    platform,
    setPlatform,
    businesses,
    refreshBusinesses,
    business,
    permissions,
    refreshWorkspace: loadWorkspace,
    noteApproval,
    selectWorkspace,
    openComposer: (options = {}) => setComposer(options),
    dataVersion,
    bumpData: () => setDataVersion((version) => version + 1),
    signOut,
    stageOf: (key) => business?.pipelineStages.find((stage) => stage.key === key) || { key, name: key || '—', color: '#94a3b8' },
    route,
  }), [user, setUser, platform, setPlatform, businesses, refreshBusinesses, business, permissions, loadWorkspace, noteApproval, selectWorkspace, dataVersion, signOut, route]);

  const titles = {
    dashboard: 'Dashboard', leads: 'Leads', followups: 'Follow-ups', customers: 'Customers', catalog: catalogNavLabel(business),
    team: 'Team', discounts: 'Discount approvals', reports: 'Reports', settings: 'Settings', quotations: 'Quotations', quote: 'Quotation', 'quotation-design': 'Quotation design',
    'forgot-password': 'Forgot password', 'reset-password': 'New password',
    admin: { businesses: 'Businesses', settings: 'Platform settings', 'deleted-leads': 'Deleted leads' }[route.id] || 'Platform overview',
  };
  // Opened from the email of "Forgot password?", also by someone who is signed in here.
  const resetting = route.page === 'reset-password';
  const title = titles[route.page] || '';
  useEffect(() => { document.title = title ? `${title} · ${platform.appName}` : platform.appName; }, [title, platform.appName]);

  if (resetting) {
    return (
      <PasswordReset token={route.id} onSaved={(email) => {
        setResetEmail(email);
        signOut('', true);
        navigate('/reset-password', { replace: true }); // the used link leaves the address bar
      }} />
    );
  }
  if (!user || route.page === 'forgot-password') return <Login onSignedIn={onSignedIn} email={resetEmail} />;
  if (booting) return <div className="boot"><Spinner label="Opening your workspace…" /></div>;

  const isSuper = user.role === 'super_admin';
  // Everyone in a team has a mobile number: who has none adds it before anything else opens.
  const incomplete = !isSuper && !mobileNumber(user.phone);
  const page = () => {
    if (route.page === 'admin') {
      if (!isSuper) return <Blocked icon={Lock} title="Super Admin only" text="This part of the app is for the platform owner." />;
      if (route.id === 'businesses') return <Businesses />;
      if (route.id === 'settings') return <PlatformSettings />;
      if (route.id === 'deleted-leads') return <DeletedLeads />;
      return <PlatformOverview />;
    }
    if (!business) {
      if (workspaceLoading) return <Spinner label="Loading the workspace…" />;
      if (isSuper) return <NoWorkspace />;
      return (
        <Blocked icon={Ban} title="Your workspace is not available" text={workspaceError?.message || 'Please try again in a moment.'}
          action={<div className="row-gap"><Button variant="secondary" icon={RefreshCw} onClick={loadWorkspace}>Try again</Button><Button variant="ghost" icon={LogOut} onClick={() => signOut()}>Sign out</Button></div>} />
      );
    }
    const off = (feature) => !isSuper && !business.features?.[feature];
    const featureOff = <Blocked icon={Lock} title="Switched off for your business" text="Ask your Super Admin to turn this feature on." />;
    const notAllowed = <Blocked icon={Lock} title="Not available for your role" text="Ask your Business Admin if you need access." />;
    switch (route.page) {
      case 'dashboard': return <Dashboard />;
      case 'leads': return <Leads />;
      case 'followups': return off('followUps') ? featureOff : <FollowUps />;
      case 'customers': return off('customers') ? featureOff : <Customers />;
      case 'catalog': return off('catalog') ? featureOff : <CatalogPage />;
      case 'quotations': return off('catalog') ? featureOff : <Quotations />;
      case 'quote': return off('catalog') ? featureOff : <QuotationStudio key={route.id} id={route.id} />;
      case 'quotation-design': return off('catalog') ? featureOff : permissions?.canManageSettings ? <QuotationDesign /> : notAllowed;
      case 'team': return permissions?.canManageTeam ? <Team /> : notAllowed;
      case 'discounts': return <Discounts />;
      case 'reports': return off('reports') ? featureOff : <Reports />;
      case 'settings': return permissions?.canManageSettings ? <Settings /> : notAllowed;
      default: return <Blocked icon={SearchX} title="Page not found" text="That address does not exist." action={<Button onClick={() => navigate('/dashboard')}>Go to the dashboard</Button>} />;
    }
  };

  return (
    <AppContext.Provider value={value}>
      <div className="app">
        <Sidebar open={navOpen} onClose={() => setNavOpen(false)} path={route.path} />
        <div className="main" ref={mainRef}>
          <Topbar onMenu={() => setNavOpen(true)} title={title} />
          <main className="page" key={business?._id || 'platform'}>{!incomplete && page()}</main>
        </div>
        {composer && business && !incomplete && <LeadComposer {...composer} onClose={() => setComposer(null)} />}
        {incomplete && <MyProfile required />}
      </div>
    </AppContext.Provider>
  );
}
