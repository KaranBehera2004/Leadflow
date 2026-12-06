import { useState } from 'react';
import { BadgeCheck, Building2, FileText, KeyRound, ListChecks, Package, SlidersHorizontal, Workflow } from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useToast } from '../lib/context';
import { count } from '../lib/format';
import { INDIAN_STATES, cleanGstin, inspectGstin } from '../lib/gstin';
import { FEATURES, RULES, SUBSCRIPTION_LABELS } from '../lib/meta';
import { navigate } from '../lib/router';
import { ListEditor, StageEditor, SwitchList, stagesPayload } from '../components/editors';
import { Badge, Button, Card, Input, Notice, PageHeader, Select, TextArea, cx } from '../components/ui';

const SECTIONS = [
  { id: 'profile', label: 'Business profile', icon: Building2 },
  { id: 'pipeline', label: 'Lead stages', icon: Workflow },
  { id: 'options', label: 'Sources & lost reasons', icon: ListChecks },
  { id: 'catalog', label: 'Catalog & quotations', icon: FileText },
  { id: 'access', label: 'Access rules', icon: KeyRound },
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
  const [form, setForm] = useState({
    label: settings.label || 'Products', otherLabel: settings.otherLabel || 'Others', gstRate: settings.gstRate ?? 18,
    quoteValidityDays: settings.quoteValidityDays ?? 15, quoteTerms: settings.quoteTerms || '', bankDetails: settings.bankDetails || '',
  });
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  return (
    <Card title="Catalog & quotations" subtitle="How the two kinds of lead are named, and what every quotation says.">
      <div className="form-grid two">
        <Input label="Catalog lead name" value={form.label} maxLength={40} onChange={(event) => set({ label: event.target.value })} hint="The first choice when creating a lead, e.g. JustConnect." />
        <Input label="Other lead name" value={form.otherLabel} maxLength={40} onChange={(event) => set({ otherLabel: event.target.value })} hint="The second choice, e.g. Others." />
        <Input label="GST rate" type="number" min="0" max="100" step="0.01" suffix="%" value={form.gstRate} onChange={(event) => set({ gstRate: event.target.value })} hint="Added to lines marked + GST." />
        <Input label="Quotation valid for" type="number" min="1" max="365" suffix="days" value={form.quoteValidityDays} onChange={(event) => set({ quoteValidityDays: event.target.value })} />
        <TextArea label="Terms & conditions" className="span-2" rows={5} value={form.quoteTerms} onChange={(event) => set({ quoteTerms: event.target.value })}
          placeholder={'1. Prices are exclusive of GST unless stated.\n2. 100% advance with the order.\n3. Wallet balance is non-refundable.'} />
        <TextArea label="Bank details" className="span-2" rows={4} value={form.bankDetails} onChange={(event) => set({ bankDetails: event.target.value })}
          placeholder={'Account name\nBank, branch\nA/c no. · IFSC'} />
      </div>
      <div className="row-gap muted small"><Package size={14} />Products and prices live in the <button type="button" className="link-btn" onClick={() => navigate('/catalog')}>catalog</button>.</div>
      <SaveBar saving={saving} error={error} onSave={() => save({ catalogSettings: { ...form, gstRate: Number(form.gstRate), quoteValidityDays: Number(form.quoteValidityDays) } }, 'Quotation settings saved')} />
    </Card>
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
  const Section = { profile: ProfileSection, pipeline: PipelineSection, options: OptionsSection, catalog: CatalogSection, access: AccessSection, plan: PlanSection }[section];
  return (
    <div className="settings-page">
      <PageHeader title="Settings" subtitle={`${business.name} · only the Business Admin can change these`} />
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {SECTIONS.map((item) => (
            <a key={item.id} href={`#/settings/${item.id}`} className={cx(section === item.id && 'active')} aria-current={section === item.id ? 'page' : undefined}>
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
