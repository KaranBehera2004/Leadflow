import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3, Building, Building2, CalendarClock, Check, ChevronDown, ChevronRight, ChevronsUpDown, FileText, Gauge, KeyRound, LayoutDashboard,
  LayoutGrid, LogOut, Menu as MenuIcon, Plus, Search, Settings2, SlidersHorizontal, Tag, Target, Trash2, UserRound, UsersRound, X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useToast } from '../lib/context';
import { personName } from '../lib/format';
import { ROLE_LABELS } from '../lib/meta';
import { navigate } from '../lib/router';
import { BrandLockup, BusinessMark, MakerCredit, ThemeToggle } from './Brand';
import { Avatar, Button, IconButton, Input, Menu, Modal, cx } from './ui';

export function catalogNavLabel(business) {
  const label = business?.catalogSettings?.label || 'Products';
  return label === 'Products' ? 'Product catalog' : `${label} catalog`;
}

export function useNavigation() {
  const { user, business, permissions } = useApp();
  const isSuper = user.role === 'super_admin';
  return useMemo(() => {
    const features = business?.features || {};
    const item = (to, label, icon, feature, also = []) => {
      if (feature && !features[feature] && !isSuper) return null;
      return { to, label, icon, off: Boolean(feature && !features[feature]), also };
    };
    const workspace = business ? [
      item('/dashboard', 'Dashboard', LayoutDashboard),
      item('/leads', 'Leads', Target),
      item('/quotations', 'Quotations', FileText, 'catalog', ['/quote', '/quotation-design']),
      item('/discounts', 'Discount approvals', Tag),
      item('/followups', 'Follow-ups', CalendarClock, 'followUps'),
      item('/customers', 'Customers', Building2, 'customers'),
      item('/catalog', catalogNavLabel(business), LayoutGrid, 'catalog'),
      permissions?.canManageTeam && item('/team', 'Team', UsersRound),
      item('/reports', 'Reports', BarChart3, 'reports'),
      permissions?.canManageSettings && item('/settings', 'Settings', Settings2),
    ].filter(Boolean) : [];
    const platform = isSuper ? [
      { to: '/admin', label: 'Overview', icon: Gauge, exact: true },
      { to: '/admin/businesses', label: 'Businesses', icon: Building },
      { to: '/admin/deleted-leads', label: 'Deleted leads', icon: Trash2 },
      { to: '/admin/settings', label: 'Platform settings', icon: SlidersHorizontal },
    ] : [];
    return { workspace, platform };
  }, [business, permissions, isSuper]);
}

// Quotations that need the person's attention, for the sidebar: to approve (Business Admin) or
// sent back to them (everyone else). Checked on every data change and once a minute.
function useDiscountCount() {
  const { business, dataVersion } = useApp();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!business) return undefined;
    let cancelled = false;
    const load = () => api.discounts.summary().then((result) => { if (!cancelled) setCount(result.pending); }).catch(() => {});
    load();
    const timer = setInterval(load, 30000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [business?._id, dataVersion]);
  return count;
}

function useQuotationCount() {
  const { business, permissions, dataVersion } = useApp();
  const [count, setCount] = useState(0);
  const on = Boolean(business && (business.features?.catalog || permissions?.role === 'super_admin'));
  const approver = Boolean(permissions?.canApproveQuotations);
  useEffect(() => {
    if (!on) return undefined;
    let cancelled = false;
    const load = () => api.quotations.summary()
      .then((summary) => { if (!cancelled) setCount(approver ? summary.toApprove : summary.sentBack); })
      .catch(() => {});
    load();
    const timer = setInterval(load, 60000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [on, approver, business?._id, dataVersion]);
  return on ? { count, approver } : { count: 0, approver };
}

// Leads waiting in Deleted leads, for the Super Admin's sidebar.
function useDeletedLeadCount(isSuper) {
  const { dataVersion } = useApp();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!isSuper) return undefined;
    let cancelled = false;
    const load = () => api.deletedLeads.count().then((result) => { if (!cancelled) setCount(result.count); }).catch(() => {});
    load();
    const timer = setInterval(load, 60000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [isSuper, dataVersion]);
  return isSuper ? count : 0;
}

function NavLink({ item, path, onNavigate, badge }) {
  const active = item.exact ? path === item.to : path === item.to || path.startsWith(`${item.to}/`) || item.also?.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
  return (
    <a href={`#${item.to}`} className={cx('nav-link', active && 'active')} aria-current={active ? 'page' : undefined} onClick={onNavigate}>
      <item.icon size={18} strokeWidth={active ? 2.3 : 2} />
      <span>{item.label}</span>
      {badge?.count > 0 && <em className={cx('nav-badge', badge.tone && `nav-badge-${badge.tone}`)} title={badge.title}>{badge.count}</em>}
      {item.off && <em className="nav-off" title="Switched off for this business">off</em>}
    </a>
  );
}

// The Super Admin's business switcher: the same row everyone else sees, as a button that
// opens the list. It closes on a click outside or Escape.
function WorkspacePicker({ onNavigate }) {
  const { businesses, business, selectWorkspace } = useApp();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const box = useRef(null);
  const matches = businesses.filter((item) => item.name.toLowerCase().includes(query.toLowerCase()));

  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => { if (!box.current?.contains(event.target)) setOpen(false); };
    const escape = (event) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <div className={cx('sb-ws-picker', open && 'open')} ref={box}>
      <button type="button" className="sb-ws sb-ws-button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-haspopup="true">
        {business ? <BusinessMark name={business.name} /> : <span className="ws-mark ws-mark-empty" aria-hidden="true"><Building size={17} /></span>}
        <span className="sb-ws-text">
          <strong>{business?.name || 'Choose a business'}</strong>
          <small>
            <i className="sb-ws-dot" aria-hidden="true" />
            <span>{business ? 'Super Admin · switch business' : `${businesses.length} business${businesses.length === 1 ? '' : 'es'}`}</span>
          </small>
        </span>
        <ChevronsUpDown size={16} className="sb-ws-caret" />
      </button>
      {open && (
        <div className="ws-list">
          {businesses.length > 5 && (
            <label className="ws-search"><Search size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a business" aria-label="Find a business" autoFocus /></label>
          )}
          {matches.map((item) => (
            <button key={item._id} type="button" className={cx('ws-option', business?._id === item._id && 'current')}
              onClick={() => { setOpen(false); selectWorkspace(item._id); onNavigate?.(); }}>
              <BusinessMark name={item.name} size="sm" />
              <span>{item.name}</span>
              {business?._id === item._id && <Check size={15} />}
            </button>
          ))}
          {!businesses.length && <p className="ws-empty">No businesses yet.</p>}
          <a className="ws-manage" href="#/admin/businesses" onClick={() => { setOpen(false); onNavigate?.(); }}>Manage businesses <ChevronRight size={14} /></a>
        </div>
      )}
    </div>
  );
}

export function Sidebar({ open, onClose, path }) {
  const { user, platform, business } = useApp();
  const nav = useNavigation();
  const quotations = useQuotationCount();
  const discounts = useDiscountCount();
  const isSuper = user.role === 'super_admin';
  const deleted = useDeletedLeadCount(isSuper);
  const badgeFor = (item) => {
    if (item.to === '/discounts') return { count: discounts, tone: 'warning', title: 'Pending discount requests' };
    if (item.to === '/quotations') return { count: quotations.count, title: quotations.approver ? `${quotations.count} waiting for your approval` : `${quotations.count} sent back for changes` };
    if (item.to === '/admin/deleted-leads') return { count: deleted, title: `${deleted} deleted lead${deleted === 1 ? '' : 's'} to restore or delete permanently`, tone: 'quiet' };
    return null;
  };
  return (
    <>
      <div className={cx('nav-scrim', open && 'show')} onClick={onClose} aria-hidden="true" />
      <aside className={cx('sidebar', open && 'open')} aria-label="Main navigation">
        <div className="sb-head">
          <div className="sb-brand">
            <BrandLockup name={platform.appName} tone="dark" />
            <IconButton icon={X} label="Close menu" className="nav-close" onClick={onClose} />
          </div>
          {isSuper ? <WorkspacePicker onNavigate={onClose} /> : business && (
            <div className="sb-ws">
              <BusinessMark name={business.name} />
              <span className="sb-ws-text">
                <strong title={business.name}>{business.name}</strong>
                <small><i className="sb-ws-dot" aria-hidden="true" /><span>{ROLE_LABELS[user.role]}</span></small>
              </span>
            </div>
          )}
        </div>
        <nav className="nav">
          {nav.platform.length > 0 && (
            <div className="nav-group">
              <p className="nav-label">Platform</p>
              {nav.platform.map((item) => <NavLink key={item.to} item={item} path={path} onNavigate={onClose} badge={badgeFor(item)} />)}
            </div>
          )}
          {nav.workspace.length > 0 && (
            <div className="nav-group">
              <p className="nav-label">Workspace</p>
              {nav.workspace.map((item) => <NavLink key={item.to} item={item} path={path} onNavigate={onClose} badge={badgeFor(item)} />)}
            </div>
          )}
        </nav>
        <div className="sidebar-foot">
          <MakerCredit />
          <span className="sidebar-version">v2.0</span>
        </div>
      </aside>
    </>
  );
}

function ProfileModal({ onClose }) {
  const { user, setUser } = useApp();
  const toast = useToast();
  const [form, setForm] = useState({ firstName: user.firstName || '', lastName: user.lastName || '', phone: user.phone || '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const result = await api.updateMe(form);
      setUser(result.user);
      toast('Your profile was saved');
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal title="My profile" subtitle={user.email} onClose={onClose} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving}>Save</Button></>}>
      <div className="form-grid two">
        <Input label="First name" value={form.firstName} onChange={(event) => setForm({ ...form, firstName: event.target.value })} required />
        <Input label="Last name" value={form.lastName} onChange={(event) => setForm({ ...form, lastName: event.target.value })} />
      </div>
      <Input label="Mobile" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} inputMode="tel" />
      {error && <p className="form-error">{error}</p>}
    </Modal>
  );
}

function PasswordModal({ onClose }) {
  const toast = useToast();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    if (form.newPassword !== form.confirm) { setError('The two new passwords do not match.'); return; }
    setSaving(true);
    setError('');
    try {
      await api.changePassword({ currentPassword: form.currentPassword, newPassword: form.newPassword });
      toast('Your password was changed');
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal title="Change password" onClose={onClose} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving}>Change password</Button></>}>
      <Input label="Current password" type="password" autoComplete="current-password" value={form.currentPassword} onChange={(event) => setForm({ ...form, currentPassword: event.target.value })} />
      <Input label="New password" type="password" autoComplete="new-password" hint="At least 8 characters." value={form.newPassword} onChange={(event) => setForm({ ...form, newPassword: event.target.value })} />
      <Input label="Repeat new password" type="password" autoComplete="new-password" value={form.confirm} onChange={(event) => setForm({ ...form, confirm: event.target.value })} />
      {error && <p className="form-error">{error}</p>}
    </Modal>
  );
}

export function Topbar({ onMenu, title }) {
  const { user, business, platform, openComposer, signOut } = useApp();
  const [dialog, setDialog] = useState('');
  const name = personName(user);
  return (
    <header className="topbar">
      <IconButton icon={MenuIcon} label="Open menu" className="nav-toggle" onClick={onMenu} />
      <div className="crumbs">
        <span>{business?.name || platform.appName}</span>
        {title && <><ChevronRight size={14} /><strong title={title}>{title}</strong></>}
      </div>
      <div className="topbar-actions">
        {business && <Button icon={Plus} onClick={() => openComposer()} className="topbar-new">New lead</Button>}
        <ThemeToggle />
        <Menu
          align="right"
          trigger={({ toggle, open }) => (
            <button type="button" className={cx('user-chip', open && 'open')} onClick={toggle} aria-label="Account menu">
              <Avatar name={name} size="sm" />
              <span className="user-text"><strong>{name}</strong><small>{ROLE_LABELS[user.role]}</small></span>
              <ChevronDown size={15} />
            </button>
          )}
          items={[
            { label: 'My profile', icon: UserRound, onClick: () => setDialog('profile') },
            { label: 'Change password', icon: KeyRound, onClick: () => setDialog('password') },
            { divider: true },
            { label: 'Sign out', icon: LogOut, onClick: signOut, danger: true },
          ]}
        />
      </div>
      {dialog === 'profile' && <ProfileModal onClose={() => setDialog('')} />}
      {dialog === 'password' && <PasswordModal onClose={() => setDialog('')} />}
    </header>
  );
}

export function NoWorkspace() {
  const { businesses, selectWorkspace } = useApp();
  return (
    <div className="no-workspace">
      <div className="no-workspace-card">
        <span className="empty-icon"><Building2 size={22} /></span>
        <h2>Choose a business to work in</h2>
        <p>Leads, customers and the catalog belong to a business. Pick one to open its workspace.</p>
        <div className="no-workspace-list">
          {businesses.map((item) => (
            <button key={item._id} type="button" onClick={() => { selectWorkspace(item._id); navigate('/dashboard'); }}>
              <BusinessMark name={item.name} size="md" />
              <span><strong>{item.name}</strong><small>{item.stats?.leads ?? 0} leads · {item.stats?.members ?? 0} members</small></span>
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
        {!businesses.length && <Button icon={Plus} onClick={() => navigate('/admin/businesses?new=1')}>Create the first business</Button>}
      </div>
    </div>
  );
}
