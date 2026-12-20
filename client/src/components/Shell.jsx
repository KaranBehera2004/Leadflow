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
import { BrandCard, BrandLockup, BusinessMark, ThemeToggle } from './Brand';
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
    const group = (id, label, items) => ({ id, label, items: items.filter(Boolean) });
    const workspace = business ? [
      group('main', '', [item('/dashboard', 'Dashboard', LayoutDashboard), item('/leads', 'Leads', Target)]),
      group('sales', 'Sales', [
        item('/quotations', 'Quotations', FileText, 'catalog', ['/quote', '/quotation-design']),
        item('/discounts', 'Discount approvals', Tag),
        item('/followups', 'Follow-ups', CalendarClock, 'followUps'),
      ]),
      group('records', 'Customers & catalog', [
        item('/customers', 'Customers', Building2, 'customers'),
        item('/catalog', catalogNavLabel(business), LayoutGrid, 'catalog'),
      ]),
      group('manage', 'Manage', [
        item('/reports', 'Reports', BarChart3, 'reports'),
        permissions?.canManageTeam && item('/team', 'Team', UsersRound),
        permissions?.canManageSettings && item('/settings', 'Settings', Settings2),
      ]),
    ] : [];
    const platform = isSuper ? [group('platform', 'Platform', [
      { to: '/admin', label: 'Overview', icon: Gauge, exact: true },
      { to: '/admin/businesses', label: 'Businesses', icon: Building },
      { to: '/admin/deleted-leads', label: 'Deleted leads', icon: Trash2 },
      { to: '/admin/settings', label: 'Platform settings', icon: SlidersHorizontal },
    ])] : [];
    return { groups: [...platform, ...workspace].filter((entry) => entry.items.length) };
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

// Sidebar groups the person folded, remembered on this device.
const FOLD_KEY = 'leadflow.navFolded';
function useFoldedGroups() {
  const [folded, setFolded] = useState(() => {
    try { return JSON.parse(localStorage.getItem(FOLD_KEY)) || []; } catch { return []; }
  });
  const toggle = (id) => setFolded((list) => {
    const next = list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id];
    try { localStorage.setItem(FOLD_KEY, JSON.stringify(next)); } catch { /* private window: forget it */ }
    return next;
  });
  return [folded, toggle];
}

const isCurrent = (item, path) => (item.exact
  ? path === item.to
  : path === item.to || path.startsWith(`${item.to}/`) || item.also?.some((prefix) => path === prefix || path.startsWith(`${prefix}/`)));

function NavLink({ item, path, onNavigate, badge }) {
  const active = isCurrent(item, path);
  return (
    <a href={`#${item.to}`} className={cx('nav-link', active && 'active')} aria-current={active ? 'page' : undefined} onClick={onNavigate}>
      <item.icon size={18} strokeWidth={active ? 2.2 : 1.9} />
      <span>{item.label}</span>
      {badge?.count > 0 && <em className={cx('nav-badge', badge.tone && `nav-badge-${badge.tone}`)} title={badge.title}>{badge.count}</em>}
      {item.off && <em className="nav-off" title="Switched off for this business">off</em>}
    </a>
  );
}

// A titled group folds away with its heading. Folded, the heading keeps a dot when the open
// page is inside it, and the count of anything waiting inside.
function NavGroup({ group, path, folded, onToggle, onNavigate, badgeFor }) {
  const links = group.items.map((item) => <NavLink key={item.to} item={item} path={path} onNavigate={onNavigate} badge={badgeFor(item)} />);
  if (!group.label) return <div className="nav-group">{links}</div>;
  const hasCurrent = group.items.some((item) => isCurrent(item, path));
  const waiting = group.items.reduce((total, item) => total + (badgeFor(item)?.count || 0), 0);
  return (
    <div className={cx('nav-group', folded && 'folded')}>
      <button type="button" className="nav-label" onClick={onToggle} aria-expanded={!folded}>
        <span>{group.label}</span>
        {folded && hasCurrent && <i className="nav-label-dot" title="The page you are on is in here" />}
        {folded && waiting > 0 && <em className="nav-badge nav-badge-quiet">{waiting}</em>}
        <ChevronDown size={16} className="nav-label-caret" aria-hidden="true" />
      </button>
      {!folded && links}
    </div>
  );
}

// The Super Admin's business switcher: the business card everyone else sees, as a button that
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
          <strong title={business?.name}>{business?.name || 'Choose a business'}</strong>
          <small>{business ? 'Super Admin · switch business' : `${businesses.length} business${businesses.length === 1 ? '' : 'es'}`}</small>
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

// The sidebar: the business you work in at the top, the pages in folding groups, and the
// JustConnect card at the bottom. Light on the light theme, dark on the dark one.
export function Sidebar({ open, onClose, path }) {
  const { user, platform, business } = useApp();
  const nav = useNavigation();
  const quotations = useQuotationCount();
  const discounts = useDiscountCount();
  const isSuper = user.role === 'super_admin';
  const deleted = useDeletedLeadCount(isSuper);
  const [folded, toggleGroup] = useFoldedGroups();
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
        <div className="sb-drawer-head">
          <BrandLockup name={platform.appName} />
          <IconButton icon={X} label="Close menu" className="nav-close" onClick={onClose} />
        </div>
        {isSuper ? <WorkspacePicker onNavigate={onClose} /> : business && (
          <div className="sb-ws">
            <BusinessMark name={business.name} />
            <span className="sb-ws-text">
              <strong title={business.name}>{business.name}</strong>
              <small>{ROLE_LABELS[user.role]}</small>
            </span>
          </div>
        )}
        <nav className="nav">
          <div className="nav-list">
            {nav.groups.map((group) => (
              <NavGroup key={group.id} group={group} path={path} onNavigate={onClose} badgeFor={badgeFor}
                folded={Boolean(group.label) && folded.includes(group.id)} onToggle={() => toggleGroup(group.id)} />
            ))}
          </div>
        </nav>
        <div className="sidebar-foot">
          <BrandCard name={platform.appName} />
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
