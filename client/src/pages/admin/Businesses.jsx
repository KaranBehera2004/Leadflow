import { useEffect, useState } from 'react';
import { ArrowRight, Building, Copy, Eye, EyeOff, LayoutGrid, Pencil, Plus, RefreshCw, Search, SquareDashed, Trash2, UserRoundPlus, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useApp, useToast } from '../../lib/context';
import { count, dateLong, inr, inrCompact, personName, relative } from '../../lib/format';
import { FEATURES, ROLE_LABELS, RULES, SUBSCRIPTION_LABELS } from '../../lib/meta';
import { mobileProblem } from '../../lib/phone';
import { navigate } from '../../lib/router';
import { BusinessMark } from '../../components/Brand';
import { SwitchList } from '../../components/editors';
import { DeleteMemberModal, MemberModal } from '../../components/MemberModal';
import {
  Avatar, Badge, Button, Card, Drawer, EmptyState, IconButton, Input, Modal, Notice, PageHeader, Select, Spinner, Tabs, Toggle, cx,
} from '../../components/ui';

const STATUS_TONES = { trial: 'info', active: 'success', suspended: 'warning', cancelled: 'danger' };
const STATUS_OPTIONS = Object.entries(SUBSCRIPTION_LABELS).map(([value, label]) => ({ value, label }));
const BUSINESS_ROLES = ['business_admin', 'operational_manager', 'admin', 'agent'];
const TEMPLATE_PRODUCTS = ['WhatsApp (WABA)', 'Cloud Telephony', 'SMS', 'RCS', 'AI Voice Bots', 'OBD', 'CRM', 'Billing app', 'Bulk WhatsApp', 'Others'];

function generatePassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  return [...crypto.getRandomValues(new Uint8Array(12))].map((byte) => alphabet[byte % alphabet.length]).join('');
}

function StatusBadge({ business }) {
  if (!business.isActive) return <Badge tone="danger" dot>Switched off</Badge>;
  return <Badge tone={STATUS_TONES[business.subscriptionStatus] || 'neutral'} dot>{SUBSCRIPTION_LABELS[business.subscriptionStatus] || business.subscriptionStatus}</Badge>;
}

function CreateBusinessModal({ onClose, onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', industry: '', phone: '', primaryEmail: '', gstin: '', template: 'justconnect', plan: 'starter', subscriptionStatus: 'trial', users: '', leads: '' });
  const [withAdmin, setWithAdmin] = useState(true);
  const [admin, setAdmin] = useState({ firstName: '', lastName: '', email: '', phone: '', password: generatePassword() });
  const [showPassword, setShowPassword] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  const setAdminField = (patch) => setAdmin((current) => ({ ...current, ...patch }));

  const save = async () => {
    if (!form.name.trim()) { setError('Enter the business name.'); return; }
    if (withAdmin && (!admin.firstName.trim() || !admin.email.trim())) { setError('Enter the Business Admin\'s name and email, or untick that section.'); return; }
    const phoneProblem = withAdmin && mobileProblem(admin.phone, 'Enter the Business Admin\'s mobile number.');
    if (phoneProblem) { setError(phoneProblem); return; }
    setSaving(true);
    setError('');
    try {
      const body = {
        name: form.name, industry: form.industry, phone: form.phone, primaryEmail: form.primaryEmail, gstin: form.gstin,
        template: form.template, plan: form.plan, subscriptionStatus: form.subscriptionStatus,
        limits: { ...(form.users ? { users: Number(form.users) } : {}), ...(form.leads ? { leads: Number(form.leads) } : {}) },
        ...(withAdmin ? { admin } : {}),
      };
      const result = await api.businesses.create(body);
      toast(`${result.business.name} created${withAdmin ? ` · ${admin.firstName} can sign in as Business Admin` : ''}`);
      onCreated(result.business);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(`Email: ${admin.email}\nPassword: ${admin.password}`); toast('Sign-in details copied', 'info'); } catch { /* the details stay on screen */ }
  };

  return (
    <Modal title="New business" subtitle="A separate workspace with its own team, leads, customers and catalog." size="lg" onClose={onClose} closeOnBackdrop={false}
      footer={(
        <>
          {error && <span className="composer-error" role="alert">{error}</span>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving}>Create business</Button>
        </>
      )}>
      <section className="form-section">
        <h3>Business</h3>
        <div className="form-grid two">
          <Input label="Business name" required value={form.name} onChange={(event) => set({ name: event.target.value })} placeholder="e.g. ImpactVibes" autoFocus />
          <Input label="Industry" value={form.industry} onChange={(event) => set({ industry: event.target.value })} placeholder="e.g. Communication services" />
          <Input label="Phone" value={form.phone} inputMode="tel" onChange={(event) => set({ phone: event.target.value })} />
          <Input label="Email" type="email" value={form.primaryEmail} onChange={(event) => set({ primaryEmail: event.target.value })} />
          <Input label="GSTIN" value={form.gstin} maxLength={15} inputClassName="mono upper" onChange={(event) => set({ gstin: event.target.value.toUpperCase() })} />
        </div>
      </section>

      <section className="form-section">
        <h3>Start with</h3>
        <div className="template-cards" role="radiogroup" aria-label="Catalog to start with">
          <button type="button" role="radio" aria-checked={form.template === 'justconnect'} className={cx('template-card', form.template === 'justconnect' && 'active')} onClick={() => set({ template: 'justconnect' })}>
            <span className="type-icon"><LayoutGrid size={20} /></span>
            <strong>JustConnect catalog</strong>
            <p>The ImpactVibes product cards with every plan and price, ready to edit.</p>
            <span className="template-products">{TEMPLATE_PRODUCTS.map((name) => <em key={name}>{name}</em>)}</span>
          </button>
          <button type="button" role="radio" aria-checked={form.template === 'blank'} className={cx('template-card', form.template === 'blank' && 'active')} onClick={() => set({ template: 'blank' })}>
            <span className="type-icon alt"><SquareDashed size={20} /></span>
            <strong>Blank</strong>
            <p>No products. The Business Admin adds their own, or works only with “Others” leads.</p>
          </button>
        </div>
      </section>

      <section className="form-section">
        <h3>Plan & limits</h3>
        <div className="form-grid four">
          <Input label="Plan" value={form.plan} onChange={(event) => set({ plan: event.target.value })} />
          <Select label="Status" value={form.subscriptionStatus} options={STATUS_OPTIONS} onChange={(event) => set({ subscriptionStatus: event.target.value })} />
          <Input label="User limit" type="number" min="1" value={form.users} placeholder="Default" onChange={(event) => set({ users: event.target.value })} />
          <Input label="Lead limit" type="number" min="1" value={form.leads} placeholder="Default" onChange={(event) => set({ leads: event.target.value })} />
        </div>
      </section>

      <section className="form-section">
        <Toggle checked={withAdmin} onChange={setWithAdmin} label="Create the Business Admin now" description="The owner of this business. They add Admins and Agents themselves." />
        {withAdmin && (
          <div className="form-grid two">
            <Input label="First name" required value={admin.firstName} onChange={(event) => setAdminField({ firstName: event.target.value })} />
            <Input label="Last name" value={admin.lastName} onChange={(event) => setAdminField({ lastName: event.target.value })} />
            <Input label="Mobile number" required value={admin.phone} inputMode="tel" autoComplete="off" placeholder="98765 43210" onChange={(event) => setAdminField({ phone: event.target.value })} />
            <Input label="Email ID" type="email" required value={admin.email} autoComplete="off" onChange={(event) => setAdminField({ email: event.target.value })} />
            <Input label="Password" className="span-2" type={showPassword ? 'text' : 'password'} value={admin.password} inputClassName="mono" autoComplete="new-password"
              hint="Share it with them; they can change it after signing in."
              onChange={(event) => setAdminField({ password: event.target.value })}
              suffix={(
                <span className="input-actions inline">
                  <IconButton icon={showPassword ? EyeOff : Eye} size="sm" label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((value) => !value)} />
                  <IconButton icon={RefreshCw} size="sm" label="Make a new password" onClick={() => setAdminField({ password: generatePassword() })} />
                  <IconButton icon={Copy} size="sm" label="Copy email and password" onClick={copy} />
                </span>
              )} />
          </div>
        )}
      </section>
    </Modal>
  );
}

function ManageDrawer({ id, onClose, onChanged }) {
  const { business: current, refreshWorkspace, selectWorkspace, user } = useApp();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('overview');
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [member, setMember] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const load = () => api.businesses.get(id).then((result) => {
    setData(result);
    const b = result.business;
    setDraft({
      plan: b.plan || 'starter', subscriptionStatus: b.subscriptionStatus, isActive: b.isActive, users: b.limits?.users, leads: b.limits?.leads,
      features: { ...b.features }, rules: { ...b.rules },
      profile: { name: b.name, legalName: b.legalName, gstin: b.gstin, phone: b.phone, primaryEmail: b.primaryEmail, website: b.website, industry: b.industry },
    });
  }).catch((err) => setError(err.message));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (body, message) => {
    setSaving(true);
    try {
      const result = await api.businesses.update(id, body);
      setData((existing) => ({ ...existing, business: result.business }));
      toast(message);
      onChanged();
      if (current?._id === id) await refreshWorkspace();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const business = data?.business;
  const stats = business?.stats || {};
  const setDraftField = (patch) => setDraft((existing) => ({ ...existing, ...patch }));
  const activeAdmins = (data?.members || []).filter((item) => item.role === 'business_admin' && item.isActive).length;
  const isLastAdmin = (item) => item.role === 'business_admin' && item.isActive && activeAdmins <= 1;

  const header = (
    <div className="ld-head">
      <div className="ld-head-top">
        {business ? <StatusBadge business={business} /> : <span className="muted">Business</span>}
        {business && <Badge className="cap">{business.plan}</Badge>}
        <div className="ld-head-actions">
          {business && <Button size="sm" iconRight={ArrowRight} onClick={() => { onClose(); selectWorkspace(id); }}>Open workspace</Button>}
          <IconButton icon={X} label="Close" onClick={onClose} />
        </div>
      </div>
      {business && <><h2 className="ld-title">{business.name}</h2><p className="ld-sub">Created {dateLong(business.createdAt)} · /{business.slug}</p></>}
    </div>
  );

  return (
    <Drawer onClose={onClose} width={820} header={header} label={business?.name || 'Business'}>
      {error ? <Notice tone="danger">{error}</Notice> : !data || !draft ? <Spinner /> : (
        <>
          <div className="mini-stats">
            <div><span>Team</span><strong>{count(stats.members)} / {count(business.limits?.users)}</strong></div>
            <div><span>Leads</span><strong>{count(stats.leads)} / {count(business.limits?.leads)}</strong></div>
            <div><span>Open value</span><strong>{inrCompact(stats.openValue)}</strong></div>
            <div><span>Won value</span><strong>{inrCompact(stats.wonValue)}</strong></div>
            <div><span>Customers</span><strong>{count(stats.customers)}</strong></div>
            <div><span>Products</span><strong>{count(stats.products)}</strong></div>
          </div>
          <Tabs value={tab} onChange={setTab} tabs={[
            { id: 'overview', label: 'Plan & status' },
            { id: 'features', label: 'Features' },
            { id: 'rules', label: 'Access rules' },
            { id: 'profile', label: 'Profile' },
            { id: 'team', label: 'Team', count: data.members.length },
          ]} />

          {tab === 'overview' && (
            <Card>
              <div className="form-grid two">
                <Input label="Plan" value={draft.plan} onChange={(event) => setDraftField({ plan: event.target.value })} hint="Any name, e.g. Starter, Growth, Enterprise." />
                <Select label="Subscription status" value={draft.subscriptionStatus} options={STATUS_OPTIONS} onChange={(event) => setDraftField({ subscriptionStatus: event.target.value })}
                  hint="Suspended or cancelled businesses cannot sign in." />
                <Input label="User limit" type="number" min="1" value={draft.users} onChange={(event) => setDraftField({ users: event.target.value })} hint={`${count(stats.members)} active now`} />
                <Input label="Lead limit" type="number" min="1" value={draft.leads} onChange={(event) => setDraftField({ leads: event.target.value })} hint={`${count(stats.leads)} leads now`} />
              </div>
              <Toggle checked={draft.isActive} onChange={(isActive) => setDraftField({ isActive })} label="Business switched on" description="Switch off to block every sign-in for this business without deleting anything." />
              <div className="save-bar">
                <Button loading={saving} onClick={() => save({ plan: draft.plan, subscriptionStatus: draft.subscriptionStatus, isActive: draft.isActive, limits: { users: Number(draft.users), leads: Number(draft.leads) } }, 'Plan and status saved')}>Save</Button>
              </div>
            </Card>
          )}

          {tab === 'features' && (
            <Card subtitle="What this business can use. Switched-off parts disappear for its team; you still see them, marked “off”.">
              <SwitchList items={FEATURES} values={draft.features} onChange={(features) => setDraftField({ features })} />
              <div className="save-bar"><Button loading={saving} onClick={() => save({ features: draft.features }, 'Features saved')}>Save features</Button></div>
            </Card>
          )}

          {tab === 'rules' && (
            <Card subtitle="The Business Admin can also change these in their Settings.">
              <SwitchList items={RULES} values={draft.rules} onChange={(rules) => setDraftField({ rules })} />
              <div className="save-bar"><Button loading={saving} onClick={() => save({ rules: draft.rules }, 'Access rules saved')}>Save rules</Button></div>
            </Card>
          )}

          {tab === 'profile' && (
            <Card>
              <div className="form-grid two">
                {[['name', 'Business name'], ['legalName', 'Legal name'], ['gstin', 'GSTIN'], ['industry', 'Industry'], ['phone', 'Phone'], ['primaryEmail', 'Email'], ['website', 'Website']].map(([key, label]) => (
                  <Input key={key} label={label} value={draft.profile[key]} inputClassName={key === 'gstin' ? 'mono upper' : undefined}
                    onChange={(event) => setDraftField({ profile: { ...draft.profile, [key]: key === 'gstin' ? event.target.value.toUpperCase() : event.target.value } })} />
                ))}
              </div>
              <p className="field-hint">The Business Admin manages the address, stages and quotation settings in their own Settings.</p>
              <div className="save-bar"><Button loading={saving} onClick={() => save(draft.profile, 'Profile saved')}>Save profile</Button></div>
            </Card>
          )}

          {tab === 'team' && (
            <Card flush title="Team" actions={<Button size="sm" icon={UserRoundPlus} onClick={() => setMember({ member: null })}>Add member</Button>}>
              {data.members.length ? (
                <div className="table-scroll">
                  <table className="data-table compact">
                    <thead><tr><th>Member</th><th>Role</th><th>Last sign-in</th><th aria-label="Actions" /></tr></thead>
                    <tbody>
                      {data.members.map((item) => (
                        <tr key={item._id} className={cx(!item.isActive && 'inactive')}>
                          <td><span className="member-cell"><Avatar name={personName(item)} photo={item.photo} size="sm" /><span><strong>{personName(item)}</strong><small>{item.email}</small></span></span></td>
                          <td><Badge tone={item.role === 'business_admin' ? 'accent' : item.role === 'admin' ? 'info' : 'neutral'}>{ROLE_LABELS[item.role]}</Badge>{!item.isActive && <Badge tone="danger" className="ml-1">Inactive</Badge>}</td>
                          <td className="muted">{item.lastLoginAt ? relative(item.lastLoginAt) : 'Never'}</td>
                          <td className="actions-cell"><span className="row-actions">
                            <IconButton icon={Pencil} size="sm" label={`Edit ${item.firstName}`} onClick={() => setMember({ member: item })} />
                            <IconButton icon={Trash2} size="sm" tone="danger" disabled={isLastAdmin(item)}
                              label={isLastAdmin(item) ? 'The only active Business Admin cannot be deleted. Add another one first.' : `Delete ${item.firstName}`} onClick={() => setDeleting(item)} />
                          </span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <EmptyState compact title="No one in this business yet" text="Add the Business Admin first." />}
            </Card>
          )}
        </>
      )}
      {member && (
        <MemberModal member={member.member} roles={BUSINESS_ROLES} business={id} selfId={user._id} onClose={() => setMember(null)}
          onSaved={() => { load(); onChanged(); }}
          onDelete={member.member && !isLastAdmin(member.member) ? (item) => { setMember(null); setDeleting(item); } : undefined} />
      )}
      {deleting && <DeleteMemberModal member={deleting} members={data.members} business={id} onClose={() => setDeleting(null)} onDeleted={() => { load(); onChanged(); }} />}
    </Drawer>
  );
}

export default function Businesses() {
  const { businesses, refreshBusinesses, selectWorkspace, route } = useApp();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(route.query.new === '1');
  const [managing, setManaging] = useState('');

  useEffect(() => {
    refreshBusinesses().catch((err) => setError(err.message)).finally(() => setLoading(false));
  }, [refreshBusinesses]);
  useEffect(() => { if (route.query.new === '1') setCreating(true); }, [route.query.new]);

  const closeCreate = () => { setCreating(false); if (route.query.new) navigate('/admin/businesses', { replace: true }); };
  const shown = businesses.filter((item) => `${item.name} ${item.industry} ${item.slug}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="businesses-page">
      <PageHeader title="Businesses" subtitle={`${count(businesses.length)} business${businesses.length === 1 ? '' : 'es'} · plans, features, limits and teams`}
        actions={<Button icon={Plus} onClick={() => setCreating(true)}>New business</Button>} />
      {businesses.length > 6 && (
        <div className="toolbar">
          <label className="search-box"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a business" aria-label="Find a business" /></label>
        </div>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      {loading && !businesses.length ? <Spinner /> : businesses.length ? (
        <div className="card card-flush table-card">
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr><th>Business</th><th>Status</th><th className="num">Team</th><th className="num">Leads</th><th className="num">Open value</th><th className="num">Won value</th><th>Catalog</th><th aria-label="Actions" /></tr>
              </thead>
              <tbody>
                {shown.map((item) => (
                  <tr key={item._id} className="click-row" onClick={() => setManaging(item._id)}>
                    <td>
                      <span className="member-cell">
                        <BusinessMark name={item.name} size="md" />
                        <span><strong>{item.name}</strong><small>{[item.industry, `since ${dateLong(item.createdAt)}`].filter(Boolean).join(' · ')}</small></span>
                      </span>
                    </td>
                    <td><StatusBadge business={item} /> <span className="muted small cap">{item.plan}</span></td>
                    <td className="num">{count(item.stats.members)}<span className="muted"> / {count(item.limits?.users)}</span></td>
                    <td className="num">{count(item.stats.leads)}<span className="muted"> · {count(item.stats.openLeads)} open</span></td>
                    <td className="num">{inr(item.stats.openValue)}</td>
                    <td className="num">{inr(item.stats.wonValue)}</td>
                    <td>{item.features?.catalog ? <span className="muted">{item.catalogSettings?.label || 'Products'} · {count(item.stats.products)}</span> : <Badge>Off</Badge>}</td>
                    <td className="actions-cell nowrap">
                      <Button size="sm" variant="ghost" onClick={(event) => { event.stopPropagation(); selectWorkspace(item._id); }}>Open</Button>
                      <Button size="sm" variant="secondary" onClick={(event) => { event.stopPropagation(); setManaging(item._id); }}>Manage</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="card">
          <EmptyState icon={Building} title="No businesses yet" text="Create ImpactVibes from the JustConnect template — its team gets the ten product cards ready to quote from."
            action={<Button icon={Plus} onClick={() => setCreating(true)}>New business</Button>} />
        </div>
      )}
      {creating && <CreateBusinessModal onClose={closeCreate} onCreated={(created) => { refreshBusinesses(); setManaging(created._id); }} />}
      {managing && <ManageDrawer id={managing} onClose={() => setManaging('')} onChanged={refreshBusinesses} />}
    </div>
  );
}
