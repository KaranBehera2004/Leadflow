import { useEffect, useState } from 'react';
import {
  ArrowRight, BadgeCheck, Building2, FileText, KeyRound, ListChecks, Mail, MessageCircle, Package, Palette, RefreshCw, SlidersHorizontal, Unplug, UsersRound, Workflow,
} from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useConfirm, useToast } from '../lib/context';
import { count, dateLong } from '../lib/format';
import { INDIAN_STATES, cleanGstin, inspectGstin } from '../lib/gstin';
import { FEATURES, RULES, SUBSCRIPTION_LABELS } from '../lib/meta';
import { navigate } from '../lib/router';
import EmailSettings from '../components/EmailSettings';
import HrmsSettings from '../components/HrmsSettings';
import QuotationApproval from '../components/QuotationApproval';
import { ListEditor, StageEditor, SwitchList, stagesPayload } from '../components/editors';
import { Badge, Button, Card, Input, Notice, PageHeader, Select, Spinner, cx } from '../components/ui';

const SECTIONS = [
  { id: 'profile', label: 'Business profile', icon: Building2 },
  { id: 'pipeline', label: 'Lead stages', icon: Workflow },
  { id: 'options', label: 'Sources & lost reasons', icon: ListChecks },
  { id: 'catalog', label: 'Catalog & quotations', icon: FileText },
  { id: 'quotation-design', label: 'Quotation design', icon: Palette, href: '#/quotation-design' },
  { id: 'access', label: 'Access rules', icon: KeyRound },
  { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { id: 'email', label: 'Email', icon: Mail },
  { id: 'hrms', label: 'HRMS', icon: UsersRound },
  { id: 'plan', label: 'Plan & features', icon: Package },
];

function useSaver() {
  const { refreshWorkspace } = useApp();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async (body, message) => {
    setSaving(true);
    setError('');
    try {
      await api.settings.update(body);
      await refreshWorkspace();
      toast(message);
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, save };
}

function SaveBar({ saving, error, onSave, dirty = true }) {
  return (
    <div className="save-bar">
      {error && <p className="form-error" role="alert">{error}</p>}
      <Button onClick={onSave} loading={saving} disabled={!dirty}>Save changes</Button>
    </div>
  );
}

function ProfileSection({ business }) {
  const { saving, error, save } = useSaver();
  const [form, setForm] = useState({
    name: business.name, legalName: business.legalName, gstin: business.gstin, phone: business.phone, primaryEmail: business.primaryEmail,
    website: business.website, industry: business.industry, address: { line1: '', line2: '', city: '', district: '', state: '', pincode: '', country: 'India', ...business.address },
  });
  const [looking, setLooking] = useState(false);
  const [lookup, setLookup] = useState('');
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  const setAddress = (patch) => setForm((current) => ({ ...current, address: { ...current.address, ...patch } }));
  const gstin = cleanGstin(form.gstin);
  const check = gstin ? inspectGstin(gstin) : null;

  const fill = async () => {
    setLooking(true);
    setLookup('');
    try {
      const result = await api.gst(gstin);
      if (result.source === 'provider' && result.data) {
        const data = result.data;
        setForm((current) => ({
          ...current,
          legalName: data.legalName || current.legalName,
          address: { ...current.address, ...Object.fromEntries(Object.entries(data.address || {}).filter(([, value]) => value)) },
        }));
        setLookup('Filled from GST records. Check and save.');
      } else {
        setAddress({ state: form.address.state || result.state });
        setLookup(result.providerError || 'Automatic GST lookup is not switched on. The state was filled from the number.');
      }
    } catch (err) {
      setLookup(err.message);
    } finally {
      setLooking(false);
    }
  };

  return (
    <Card title="Business profile" subtitle="Printed on quotations, so keep it accurate.">
      <div className="form-grid two">
        <Input label="Business name" required value={form.name} onChange={(event) => set({ name: event.target.value })} />
        <Input label="Legal name" value={form.legalName} onChange={(event) => set({ legalName: event.target.value })} placeholder="As registered for GST" />
        <div className="field">
          <span className="field-label">GSTIN</span>
          <div className="row-gap nowrap-row">
            <div className="input-wrap grow"><input className="input mono upper" value={form.gstin} maxLength={15} onChange={(event) => set({ gstin: event.target.value.toUpperCase() })} aria-label="GSTIN" /></div>
            {check?.valid && <Button variant="secondary" size="sm" onClick={fill} loading={looking}>Fill from GST</Button>}
          </div>
          {gstin && check && !check.valid && gstin.length >= 15 && <p className="field-error">{check.message}</p>}
          {check?.valid && <p className="field-hint">Valid · {check.state} · PAN {check.pan}</p>}
          {lookup && <p className="field-hint">{lookup}</p>}
        </div>
        <Input label="Industry" value={form.industry} onChange={(event) => set({ industry: event.target.value })} />
        <Input label="Phone" value={form.phone} onChange={(event) => set({ phone: event.target.value })} inputMode="tel" />
        <Input label="Email" type="email" value={form.primaryEmail} onChange={(event) => set({ primaryEmail: event.target.value })} />
        <Input label="Website" className="span-2" value={form.website} onChange={(event) => set({ website: event.target.value })} />
        <Input label="Address line 1" className="span-2" value={form.address.line1} onChange={(event) => setAddress({ line1: event.target.value })} />
        <Input label="Address line 2" className="span-2" value={form.address.line2} onChange={(event) => setAddress({ line2: event.target.value })} />
        <Input label="City" value={form.address.city} onChange={(event) => setAddress({ city: event.target.value })} />
        <Input label="District" value={form.address.district} onChange={(event) => setAddress({ district: event.target.value })} />
        <Select label="State" value={form.address.state} placeholder="Choose a state" options={INDIAN_STATES.includes(form.address.state) || !form.address.state ? INDIAN_STATES : [form.address.state, ...INDIAN_STATES]} onChange={(event) => setAddress({ state: event.target.value })} />
        <Input label="PIN code" value={form.address.pincode} maxLength={6} inputMode="numeric" onChange={(event) => setAddress({ pincode: event.target.value.replace(/\D/g, '') })} />
      </div>
      <SaveBar saving={saving} error={error} onSave={() => save({ profile: { ...form, gstin } }, 'Business profile saved')} />
    </Card>
  );
}

function PipelineSection({ business }) {
  const { saving, error, save } = useSaver();
  const [stages, setStages] = useState(() => business.pipelineStages.map((stage) => ({ ...stage })));
  return (
    <Card title="Lead stages" subtitle="Leads move through these stages from left to right. Rename, recolour, reorder or add stages.">
      <Notice tone="info">The <strong>won stage</strong> closes the order: a lead reaching it is counted as won and its customer becomes a paying customer. Lost is not a stage — any open lead can be marked lost with a reason.</Notice>
      <StageEditor stages={stages} onChange={setStages} />
      <div className="stage-preview" aria-label="Preview">
        {stages.map((stage, index) => (
          <span key={stage.key || stage.tmp || index} style={{ '--stage': stage.color }} className={cx(stage.isWon && 'won')}>{stage.name || 'Untitled'}</span>
        ))}
      </div>
      <SaveBar saving={saving} error={error} onSave={() => save({ pipelineStages: stagesPayload(stages) }, 'Lead stages saved')} />
    </Card>
  );
}

function OptionsSection({ business }) {
  const { saving, error, save } = useSaver();
  const [sources, setSources] = useState(business.sources || []);
  const [reasons, setReasons] = useState(business.lostReasons || []);
  return (
    <Card title="Sources & lost reasons" subtitle="The choices people pick from on every lead.">
      <div className="options-grid">
        <div>
          <h3 className="sub-title">Lead sources</h3>
          <p className="field-hint">Where leads come from — used in Reports.</p>
          <ListEditor values={sources} onChange={setSources} placeholder="e.g. IndiaMART" />
        </div>
        <div>
          <h3 className="sub-title">Lost reasons</h3>
          <p className="field-hint">Asked when a lead is marked lost.</p>
          <ListEditor values={reasons} onChange={setReasons} placeholder="e.g. Chose a competitor" />
        </div>
      </div>
      <SaveBar saving={saving} error={error} onSave={() => save({ sources, lostReasons: reasons }, 'Options saved')} />
    </Card>
  );
}

function CatalogSection({ business }) {
  const { saving, error, save } = useSaver();
  const settings = business.catalogSettings || {};
  const [form, setForm] = useState({ label: settings.label || 'Products', otherLabel: settings.otherLabel || 'Others', gstRate: settings.gstRate ?? 18 });
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  return (
    <>
      <Card title="Catalog & quotations" subtitle="How the two kinds of lead are named, and the GST on quotes.">
        <div className="form-grid two">
          <Input label="Catalog lead name" value={form.label} maxLength={40} onChange={(event) => set({ label: event.target.value })} hint="The first choice when creating a lead, e.g. JustConnect." />
          <Input label="Other lead name" value={form.otherLabel} maxLength={40} onChange={(event) => set({ otherLabel: event.target.value })} hint="The second choice, e.g. Others." />
          <Input label="GST rate" type="number" min="0" max="100" step="0.01" suffix="%" value={form.gstRate} onChange={(event) => set({ gstRate: event.target.value })} hint="Added to lines marked + GST." />
        </div>
        <div className="row-gap muted small"><Package size={14} />Products and prices live in the <button type="button" className="link-btn" onClick={() => navigate('/catalog')}>catalog</button>.</div>
        <SaveBar saving={saving} error={error} onSave={() => save({ catalogSettings: { ...form, gstRate: Number(form.gstRate) } }, 'Catalog settings saved')} />
      </Card>
      <QuotationApproval />
      <Card title="Quotation PDF" subtitle="Logo, layout, colours, bank information, terms, signature and validity.">
        <div className="design-link">
          <Palette size={20} />
          <p>Everything on the quotation PDF, with a live preview, is in Quotation design.</p>
          <Button variant="secondary" iconRight={ArrowRight} onClick={() => navigate('/quotation-design')}>Open Quotation design</Button>
        </div>
      </Card>
    </>
  );
}

function AccessSection({ business }) {
  const { saving, error, save } = useSaver();
  const [rules, setRules] = useState({ ...business.rules });
  return (
    <Card title="Access rules" subtitle="What Agents and Admins may do. The Business Admin can always do everything.">
      <SwitchList items={RULES} values={rules} onChange={setRules} />
      <SaveBar saving={saving} error={error} onSave={() => save({ rules }, 'Access rules saved')} />
    </Card>
  );
}

const KEY_SHAPE = /^wk_[a-f0-9]{48}$/;
const plusPhone = (phone) => (phone ? (String(phone).startsWith('+') ? phone : `+${phone}`) : '');

function KeyForm({ busy, onConnect, label = 'Connect', onCancel }) {
  const [key, setKey] = useState('');
  const clean = key.trim();
  return (
    <form className="wa-key-form" onSubmit={(event) => { event.preventDefault(); if (KEY_SHAPE.test(clean)) onConnect(clean); }}>
      <Input label="API key" type="password" autoComplete="off" spellCheck={false} placeholder="wk_…" value={key} onChange={(event) => setKey(event.target.value)}
        hint="Kept encrypted. Nobody can see it again after you connect." error={clean && !KEY_SHAPE.test(clean) ? 'Paste the whole key: it starts with wk_ and is 51 characters long.' : ''} />
      <div className="wa-key-actions">
        {onCancel && <Button variant="secondary" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" icon={MessageCircle} loading={busy} disabled={!KEY_SHAPE.test(clean)}>{label}</Button>
      </div>
    </form>
  );
}

function WhatsAppSection({ business }) {
  const { permissions, refreshWorkspace } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const [connection, setConnection] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [replacing, setReplacing] = useState(false);
  const featureOn = Boolean(business.features?.whatsapp || permissions.role === 'super_admin');

  useEffect(() => {
    if (!featureOn) return;
    api.whatsapp.get().then((result) => setConnection(result.connection)).catch((err) => setLoadError(err.message));
  }, [featureOn]);

  const run = async (name, call, message) => {
    setBusy(name);
    setError('');
    try {
      const result = await call();
      setConnection(result.connection);
      setReplacing(false);
      await refreshWorkspace();
      if (message) toast(message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  if (!featureOn) {
    return (
      <Card title="WhatsApp">
        <Notice icon={MessageCircle} title="WhatsApp is switched off for this business">Ask your Super Admin to turn it on.</Notice>
      </Card>
    );
  }
  if (loadError) return <Card title="WhatsApp"><Notice tone="danger" title="Could not load the WhatsApp connection">{loadError}</Notice></Card>;
  if (!connection) return <Card title="WhatsApp"><Spinner /></Card>;

  if (!connection.connected) {
    return (
      <Card title="Connect WhatsApp" subtitle="Send messages and quotations to customers from your JustConnect WhatsApp number. Their replies arrive in the WhatsApp app’s Inbox.">
        <ol className="steps">
          <li>Open the <strong>JustConnect WhatsApp</strong> app and go to <strong>Integrations → API keys</strong>.</li>
          <li>Make a key with <strong>Add and update customers</strong>, <strong>Read templates</strong> and <strong>Send messages</strong> ticked. Pick the number to send from.</li>
          <li>Copy the key (it starts with <strong>wk_</strong>) and paste it here.</li>
        </ol>
        <KeyForm busy={busy === 'connect'} onConnect={(apiKey) => run('connect', () => api.whatsapp.connect(apiKey), 'WhatsApp connected')} />
        {error && <p className="form-error" role="alert">{error}</p>}
      </Card>
    );
  }

  const disconnect = async () => {
    if (await confirm({ title: 'Disconnect WhatsApp?', message: 'Nobody can send WhatsApp messages from LeadFlow until it is connected again. Chats already sent stay in the WhatsApp app.', confirmLabel: 'Disconnect', danger: true })) {
      await run('disconnect', api.whatsapp.disconnect, 'WhatsApp disconnected');
    }
  };
  const numberOptions = connection.numbers.map((number) => ({ value: number.id, label: [number.name, plusPhone(number.phone)].filter(Boolean).join(' · ') }));
  return (
    <>
      <Card title="WhatsApp" subtitle="Messages from LeadFlow go from the number below. Customers’ replies arrive in the WhatsApp app’s Inbox." actions={<Badge tone="success" dot>Connected</Badge>}>
        <div className="mini-stats wa-stats">
          <div><span>WhatsApp account</span><strong>{connection.account || '—'}</strong></div>
          <div><span>Key</span><strong className="mono">{connection.keyPrefix}…</strong></div>
          <div><span>Connected</span><strong>{dateLong(connection.connectedAt)}</strong>{connection.connectedBy && <small>by {connection.connectedBy}</small>}</div>
        </div>
        <Select label="Send from" value={connection.numberId} options={numberOptions} disabled={busy === 'number' || numberOptions.length < 2}
          hint={numberOptions.length < 2 ? 'This key may use one number. To use another, make a key for it in the WhatsApp app.' : 'Every message from LeadFlow goes from this number.'}
          onChange={(event) => run('number', () => api.whatsapp.update({ numberId: event.target.value }), 'Send-from number saved')} />
        {replacing && <KeyForm label="Use this key" busy={busy === 'connect'} onCancel={() => { setReplacing(false); setError(''); }} onConnect={(apiKey) => run('connect', () => api.whatsapp.connect(apiKey), 'New key connected')} />}
        {error && <p className="form-error" role="alert">{error}</p>}
        {!replacing && (
          <div className="wa-key-actions">
            <Button variant="ghost" icon={Unplug} loading={busy === 'disconnect'} onClick={disconnect}>Disconnect</Button>
            <Button variant="secondary" icon={KeyRound} onClick={() => { setReplacing(true); setError(''); }}>Use a different key</Button>
            <Button variant="secondary" icon={RefreshCw} loading={busy === 'check'} onClick={() => run('check', api.whatsapp.check, 'The key works')}>Test again</Button>
          </div>
        )}
      </Card>
      <Notice icon={MessageCircle} title="The 24-hour rule">
        WhatsApp lets you send any message or a quotation PDF only within 24 hours after the customer last messaged your number. After that, only approved templates can go.
        Make templates in the WhatsApp app → Templates; approved ones appear in LeadFlow by themselves. For quotations, use a template with a Document heading.
      </Notice>
    </>
  );
}

function PlanSection({ business }) {
  return (
    <Card title="Plan & features" subtitle="Set by your Super Admin. Ask them to change these.">
      <div className="mini-stats">
        <div><span>Plan</span><strong className="cap">{business.plan || 'Starter'}</strong></div>
        <div><span>Status</span><strong>{SUBSCRIPTION_LABELS[business.subscriptionStatus] || business.subscriptionStatus}</strong></div>
        <div><span>User limit</span><strong>{count(business.limits?.users)}</strong></div>
        <div><span>Lead limit</span><strong>{count(business.limits?.leads)}</strong></div>
      </div>
      <ul className="feature-list">
        {FEATURES.map((feature) => (
          <li key={feature.key} className={cx(!business.features?.[feature.key] && 'off')}>
            <BadgeCheck size={18} />
            <div><strong>{feature.label}</strong><small>{feature.description}</small></div>
            <Badge tone={business.features?.[feature.key] ? 'success' : 'neutral'}>{business.features?.[feature.key] ? 'On' : 'Off'}</Badge>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function Settings() {
  const { business, route } = useApp();
  const section = SECTIONS.some((item) => item.id === route.id) ? route.id : 'profile';
  const Section = { profile: ProfileSection, pipeline: PipelineSection, options: OptionsSection, catalog: CatalogSection, access: AccessSection, whatsapp: WhatsAppSection, email: EmailSettings, hrms: HrmsSettings, plan: PlanSection }[section];
  return (
    <div className="settings-page">
      <PageHeader title="Settings" subtitle={`${business.name} · only the Business Admin can change these`} />
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {SECTIONS.map((item) => (
            <a key={item.id} href={item.href || `#/settings/${item.id}`} className={cx(section === item.id && 'active')} aria-current={section === item.id ? 'page' : undefined}>
              <item.icon size={16} />{item.label}
            </a>
          ))}
          <p className="settings-nav-note"><SlidersHorizontal size={13} />Features and limits are set by the Super Admin.</p>
        </nav>
        <div className="settings-body">
          <Section key={`${section}-${business._id}`} business={business} />
        </div>
      </div>
    </div>
  );
}
