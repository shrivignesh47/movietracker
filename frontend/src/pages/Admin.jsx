import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, ArrowUpRight, Bell, CreditCard, Gauge, LayoutDashboard, LogOut, Mail, Film, Megaphone,
  Pause, Play, RefreshCw, Tags, Ticket, Trash2, Users, Wallet,
} from 'lucide-react';
import AdminBilling from '../components/AdminBilling';
import Login from './Login';
import { adminDate } from '../components/AdminHealth';
import AdminOverview from '../components/AdminOverview';
import AdminRazorpayTest from '../components/AdminRazorpayTest';
import AdminPaidCustomers from '../components/AdminPaidCustomers';
import AdminOffers from '../components/AdminOffers';
import AdminSubscription from '../components/AdminSubscription';
import AdminPromotions from '../components/AdminPromotions';
import AdminCampaigns from '../components/AdminCampaigns';
import DeliveryReportButton from '../components/DeliveryReportButton';
import SitePresence from '../components/SitePresence';
import { supabase, admin } from '../api';
import { toast } from 'react-hot-toast';
import { trackerDeliveryDetails, trackerPhase } from '../trackerStatus';
import './admin-dashboard.css';

export default function AdminPage() {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [users, setUsers] = useState([]);
  const [allAlerts, setAllAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [access, setAccess] = useState(null);
  const [operator, setOperator] = useState(null);
  const [trackerFilter, setTrackerFilter] = useState('All');
  const [trackersLoaded, setTrackersLoaded] = useState(false);
  const [alertError, setAlertError] = useState(false);
  const [updatingTracker, setUpdatingTracker] = useState(null);
  const latestTrackerRequest = useRef(0);

  const refreshAlerts = async () => {
    const request = ++latestTrackerRequest.current;
    try {
      const { data } = await admin.alerts();
      if (request !== latestTrackerRequest.current) return;
      setAllAlerts(data.alerts);
      setTrackersLoaded(true);
      setAlertError(false);
    } catch {
      if (request === latestTrackerRequest.current) setAlertError(true);
    }
  };

  useEffect(() => {
    loadData();
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') setAccess('guest');
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (access !== 'granted' || operator?.role !== 'superadmin') return;
    refreshAlerts();
    const timer = setInterval(refreshAlerts, 30_000);
    return () => clearInterval(timer);
  }, [access, operator]);

  const loadData = async () => {
    setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setAccess('guest'); return; }

      // Check superadmin
      const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single();
      if (!['superadmin', 'subadmin'].includes(profile?.role)) {
        setAccess('denied');
        return;
      }

      setOperator({ id: user.id, role: profile.role, email: user.email });
      setAccess('granted');
      if (profile.role === 'subadmin') return;
      const uRes = await admin.users();
      setUsers(uRes.data || []);
      if (uRes.error) toast.error('Could not load customer accounts');
    } catch (err) {
      toast.error('Failed to load admin data');
    } finally {
      setLoading(false);
    }
  };

  const handleSetRole = async (id, role) => {
    if (!window.confirm(`Change this account's role to ${role}?`)) return;
    try {
      const { error } = await admin.setRole(id, role);
      if (error) throw error;
      setUsers((list) => list.map((u) => (u.id === id ? { ...u, role } : u)));
      toast.success(`Role updated to ${role}`);
    } catch (err) {
      toast.error('Failed to update role');
    }
  };

  const handleToggleAdminAlert = async (id, current) => {
    setUpdatingTracker(id);
    try {
      const { data, error } = await admin.toggleAlert(id, !current);
      if (error) throw error;
      latestTrackerRequest.current += 1;
      setAllAlerts((list) => list.map((a) => a.id === id ? { ...a, is_active: data.is_active, status: data.status } : a));
      toast.success(data.status === 'expired' ? 'Tracking ended' : data.is_active ? 'Tracker resumed' : 'Tracker paused');
    } catch (err) {
      toast.error('Could not update this tracker.');
    } finally {
      setUpdatingTracker(null);
    }
  };

  const handleRemoveAdminAlert = async (alert) => {
    if (!window.confirm(`Remove the tracker for "${alert.movie_title}"? This permanently deletes the alert.`)) return;
    setUpdatingTracker(alert.id);
    try {
      const { error } = await admin.removeAlert(alert.id);
      if (error) throw error;
      latestTrackerRequest.current += 1;
      setAllAlerts((list) => list.filter((item) => item.id !== alert.id));
      toast.success('Tracker removed');
    } catch {
      toast.error('Could not remove this tracker.');
    } finally {
      setUpdatingTracker(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-dark-980 p-6">
        <div className="text-center">
          <div className="w-10 h-10 border-4 border-accent-500 border-t-transparent rounded-full animate-spin mb-4"></div>
          <p className="text-white/50 text-sm">Loading admin panel…</p>
        </div>
      </div>
    );
  }

  if (access === 'guest') return <Login onAdminSignIn={loadData} />;
  if (access !== 'granted') return (
    <section className="glass-panel p-6 mt-8 max-w-lg mx-auto space-y-4">
      <h1 className="text-xl font-bold">Superadmin access required</h1>
      <p className="text-sm text-white/60">Sign in with an account that has Superadmin access.</p>
      <button className="btn-primary" onClick={async () => {
        const { error } = await supabase.auth.signOut();
        if (error) toast.error(error.message);
      }}>Switch account</button>
    </section>
  );

  const superadmin = operator?.role === 'superadmin';
  const sections = [
    ['overview', 'Overview', LayoutDashboard],
    ...(superadmin ? [
      ['alerts', 'Trackers', Bell], ['users', 'Accounts', Users], ['paid', 'Paid customers', Wallet],
      ['plans', 'Subscriptions', Activity], ['payments', 'Transactions', CreditCard], ['offers', 'Prices and coupons', Tags],
      ['promotions', 'Announcements', Megaphone], ['featured', 'Featured movies', Film],
      ['campaigns', 'Email campaigns', Mail],
    ] : []),
  ];
  const currentSection = sections.some(([key]) => hash === '#admin-' + key) ? hash : '#admin-overview';
  const trackerSummary = superadmin && trackersLoaded && !alertError ? allAlerts.reduce((summary, tracker) => {
    const status = trackerStatus(tracker);
    if (trackerPhase(tracker) === 'triggered') summary.triggered += 1;
    else if (status === 'Watching') summary.watching += 1;
    else if (status === 'Paused') summary.paused += 1;
    else if (status === 'Expired') summary.expired += 1;
    return summary;
  }, { total: allAlerts.length, watching: 0, paused: 0, triggered: 0, expired: 0 }) : null;

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) toast.error(error.message);
    else navigate('/webuildin/admin', { replace: true });
  }

  return (
    <div className="admin-workspace">
      <SitePresence accountId={operator.id} />
      <header className="admin-topbar">
        <a href="#admin-overview" className="admin-brand">
          <span><Ticket size={17} aria-hidden="true" /></span> MovieTracker
        </a>
        <div className="admin-top-actions">
          <Link to="/dashboard" className="btn-outline">
            <ArrowUpRight size={15} aria-hidden="true" /> <span>Open tracker</span>
          </Link>
          <span className="admin-identity" title={operator.email}>
            <span className="admin-avatar" aria-hidden="true">{operator.email?.charAt(0).toUpperCase() || 'A'}</span>
            <span>{superadmin ? 'Superadmin' : 'Subadmin'}</span>
          </span>
          <button type="button" className="btn-outline" onClick={signOut} aria-label="Sign out" title="Sign out">
            <LogOut size={15} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="admin-layout">
        <nav aria-label="Administration" className="admin-sidebar">
          {sections.map(([key, label, Icon]) => (
            <a key={key} href={`#admin-${key}`} aria-current={currentSection === `#admin-${key}` ? 'location' : undefined}>
              <Icon size={17} aria-hidden="true" />
              {label}
            </a>
          ))}
        </nav>

        <main className="admin-content">
          {currentSection === '#admin-overview' && <div id="admin-overview" className="admin-anchor">
            <div className="admin-title">
              <span className="admin-title-icon"><Gauge size={24} aria-hidden="true" /></span>
              <h1>{superadmin ? 'Operations dashboard' : 'Subadmin analytics'}</h1>
            </div>
            <AdminOverview trackerSummary={trackerSummary} />
            {superadmin && <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {sections.slice(1).map(([key, label, Icon]) => <a key={key} href={'#admin-' + key}
                className="admin-card flex items-center gap-3 p-4 font-semibold hover:border-accent-400/50">
                <Icon size={18} className="text-accent-300" /> {label}<ArrowUpRight size={15} className="ml-auto" />
              </a>)}
            </div>}
          </div>}
          {superadmin && <>
            {currentSection === '#admin-alerts' && <DashboardSection id="alerts" title="Trackers">
              <div className="flex flex-wrap gap-3 items-end">
                <label className="text-sm">Tracking status
                  <select className="glass-input mt-1" value={trackerFilter} onChange={(event) => setTrackerFilter(event.target.value)}>
                    {['All', 'Watching', 'Notification queued', 'Pushed', 'Email accepted', 'Push failed', 'No Telegram link', 'Bot not configured', 'Triggered', 'Paused', 'Expired'].map((value) =>
                      <option key={value}>{value}</option>
                    )}
                  </select>
                </label>
                <button type="button" className="btn-outline" onClick={refreshAlerts}><RefreshCw size={14} aria-hidden="true" /> Refresh trackers</button>
              </div>
              {alertError ? <p role="alert">Trackers could not be loaded. Use Refresh trackers to try again.</p> :
                <AlertList
                  alerts={allAlerts.filter((alert) => trackerFilter === 'All' || trackerStatus(alert) === trackerFilter)}
                  busy={updatingTracker !== null}
                  onToggle={handleToggleAdminAlert}
                  onRemove={handleRemoveAdminAlert}
                />}
            </DashboardSection>}
            {currentSection === '#admin-users' && <DashboardSection id="users" title="Accounts">
              <UserList users={users} operatorId={operator.id} onSetRole={handleSetRole} />
            </DashboardSection>}
            {currentSection === '#admin-paid' && <div id="admin-paid" className="admin-section admin-anchor">
              <AdminPaidCustomers />
            </div>}
            {currentSection === '#admin-plans' && <DashboardSection id="plans" title="Packages and subscriptions">
              <AdminSubscription />
              <AdminBilling kind="plans" />
            </DashboardSection>}
            {currentSection === '#admin-payments' && <DashboardSection id="payments" title="Transactions">
              <AdminRazorpayTest />
              <AdminBilling kind="payments" />
            </DashboardSection>}
            {currentSection === '#admin-offers' && <DashboardSection id="offers" title="Prices and coupons">
              <AdminOffers />
            </DashboardSection>}
            {currentSection === '#admin-promotions' && <DashboardSection id="promotions" title="Announcements and promotions">
              <AdminPromotions />
            </DashboardSection>}
            {currentSection === '#admin-featured' && <DashboardSection id="featured" title="Featured movies">
              <AdminSubscription featured />
            </DashboardSection>}
            {currentSection === '#admin-campaigns' && <DashboardSection id="campaigns" title="Email campaigns">
              <AdminCampaigns />
            </DashboardSection>}
          </>}
        </main>
      </div>
    </div>
  );
}

function DashboardSection({ id, title, children }) {
  const heading = `admin-${id}-heading`;
  return (
    <section id={`admin-${id}`} aria-labelledby={heading} className="admin-section admin-anchor space-y-4">
      <h2 id={heading} className="text-xl font-bold">{title}</h2>
      {children}
    </section>
  );
}

function UserList({ users, operatorId, onSetRole }) {
  return (
    <div className="glass-panel rounded-3xl overflow-x-auto">
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-white/10 bg-white/5">
            <th className="px-6 py-4 text-xs font-semibold text-white/40 uppercase tracking-wider">Name</th>
            <th className="px-6 py-4 text-xs font-semibold text-white/40 uppercase tracking-wider">Email</th>
            <th className="px-6 py-4 text-xs font-semibold text-white/40 uppercase tracking-wider">Role</th>
            <th className="px-6 py-4 text-xs font-semibold text-white/40 uppercase tracking-wider">Telegram</th>
            <th className="px-6 py-4 text-xs font-semibold text-white/40 uppercase tracking-wider">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/10">
          {users.map((u) => (
            <tr key={u.id} className="hover:bg-white/5 transition-colors">
              <td className="px-6 py-4">
                <div className="text-white font-medium">{u.name || 'Unnamed'}</div>
              </td>
              <td className="px-6 py-4 text-white/70 text-sm">{u.email}</td>
              <td className="px-6 py-4">
                <select
                  value={u.role || 'user'}
                  disabled={u.id === operatorId}
                  aria-label={`Role for ${u.email}`}
                  onChange={(e) => onSetRole(u.id, e.target.value)}
                  className="bg-transparent border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-accent-500 focus:ring-1 focus:ring-accent-500"
                >
                  <option value="user">User</option>
                  <option value="subadmin">Subadmin (analytics)</option>
                  <option value="superadmin">Superadmin</option>
                </select>
              </td>
              <td className="px-6 py-4 text-white/70 text-sm">
                {u.telegram_chat_id ? `✅ ${u.telegram_chat_id}` : '—'}
              </td>
              <td className="px-6 py-4">
                <DeliveryReportButton userId={u.id} />
              </td>
            </tr>
          ))}
          {users.length === 0 && (
            <tr>
              <td colSpan={5} className="px-6 py-12 text-center text-white/50">No users found</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function trackerStatus(alert) {
  const phase = trackerPhase(alert);
  if (phase === 'triggered') {
    if (alert.telegram_delivery !== 'sent' && alert.email_delivery === 'accepted') return 'Email accepted';
    return { sent: 'Pushed', failed: 'Push failed', not_linked: 'No Telegram link',
      not_configured: 'Bot not configured' }[alert.telegram_delivery] || 'Triggered';
  }
  return { expired: 'Expired', watching: 'Watching', paused: 'Paused', queued: 'Notification queued' }[phase];
}

function AlertList({ alerts, busy, onToggle, onRemove }) {
  return (
    <div className="glass-panel rounded-3xl overflow-x-auto">
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-white/10 bg-white/5">
            <th className="px-6 py-4 text-xs font-semibold text-white/40 uppercase tracking-wider">Movie</th>
            <th className="px-6 py-4 text-xs font-semibold text-white/40 uppercase tracking-wider">User</th>
            <th className="px-6 py-4 text-xs font-semibold text-white/40 uppercase tracking-wider">City / Primary scan</th>
            <th className="px-6 py-4 text-xs font-semibold text-white/40 uppercase tracking-wider">Theater</th>
            <th className="px-6 py-4 text-xs font-semibold text-white/40 uppercase tracking-wider">Status</th>
            <th className="px-6 py-4 text-xs font-semibold text-white/40 uppercase tracking-wider">Last checked (IST)</th>
            <th className="px-6 py-4 text-xs font-semibold text-white/40 uppercase tracking-wider">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/10">
          {alerts.map((a) => {
            const status = trackerStatus(a);
            const active = status === 'Watching';
            return (
              <tr key={a.id} className="hover:bg-white/5 transition-colors">
                <td className="px-6 py-4">
                  <div className="text-white font-medium text-sm">{a.movie_title}</div>
                </td>
                <td className="px-6 py-4 text-white/70 text-sm">
                  {(a.profiles?.email || 'Unknown')}
                </td>
                <td className="px-6 py-4 text-white/70 text-sm">
                  {a.city_code} • {a.source}
                </td>
                <td className="px-6 py-4 text-white/70 text-sm truncation max-w-[160px]">
                  {a.theater_name || 'All theaters'}
                </td>
                <td className="px-6 py-4">
                  <span className={`inline-flex whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold ${
                    active || status === 'Pushed' || status === 'Email accepted'
                      ? 'bg-green-500/15 text-green-400 border-green-500/30'
                      : status === 'Push failed'
                        ? 'bg-red-500/15 text-red-400 border-red-500/30'
                        : 'bg-white/5 text-white/70 border-white/15'
                  }`}>
                    {status}
                  </span>
                  {trackerPhase(a) === 'triggered' && trackerDeliveryDetails(a).map((detail) => (
                    <p key={detail} className="mt-1 text-xs text-white/55">{detail}</p>
                  ))}
                  {active && a.last_check_note && <p className="mt-1 text-xs text-white/50">{a.last_check_note}</p>}
                </td>
                <td className="px-6 py-4 text-xs text-white/70">{adminDate(a.last_checked_at)}</td>
                <td className="px-6 py-4">
                  <div className="flex items-center gap-2 whitespace-nowrap">
                    {(status === 'Watching' || status === 'Paused') && (
                      <button type="button" disabled={busy} className="btn-outline"
                        onClick={() => onToggle(a.id, active)}>
                        {active ? <Pause size={14} /> : <Play size={14} />}
                        {active ? 'Pause' : 'Resume'}
                      </button>
                    )}
                    <button type="button" disabled={busy} className="btn-outline text-red-400"
                      onClick={() => onRemove(a)}>
                      <Trash2 size={14} /> Remove
                    </button>
                    <DeliveryReportButton userId={a.user_id} alertId={a.id} />
                  </div>
                </td>
              </tr>
            );
          })}
          {alerts.length === 0 && (
            <tr>
              <td colSpan={7} className="px-6 py-12 text-center text-white/50">No alerts found</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
