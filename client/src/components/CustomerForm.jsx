import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, BadgeCheck, Building2, CircleCheck, Info, Loader2, Phone, Plus, UserRound, X } from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../lib/context';
import { dateLong } from '../lib/format';
import { INDIAN_STATES, cleanGstin, inspectGstin } from '../lib/gstin';
import { Button, IconButton, Input, Segmented, Select, TextArea, cx } from './ui';

export const emptyCustomer = () => ({
  companyName: '', contactName: '', designation: '', phone: '', altPhone: '', whatsapp: '', email: '', website: '', industry: '',
  gstin: '', legalName: '', tradeName: '', pan: '', constitution: '', gstStatus: '', gstRegisteredOn: '', taxpayerType: '',
  natureOfBusiness: [], gstSource: '', phones: [],
  address: { line1: '', line2: '', city: '', district: '', state: '', pincode: '', country: 'India' },
  type: 'prospect', source: '', notes: '', owner: '',
});

export function customerToForm(customer) {
  const base = emptyCustomer();
  if (!customer) return base;
  const form = { ...base };
  for (const key of Object.keys(base)) if (customer[key] !== undefined && customer[key] !== null && key !== 'address') form[key] = customer[key];
  form.address = { ...base.address, ...(customer.address || {}) };
  form.owner = customer.owner?._id || customer.owner || '';
  form.gstin = customer.gstin || '';
  form.phones = (customer.phones || []).map((item) => ({ number: item.number || '', label: item.label || '' }));
  return form;
}

export function customerPayload(form, { includeOwner = false } = {}) {
  const { owner, ...rest } = form;
  const phones = (form.phones || []).filter((item) => item.number.trim()).map((item) => ({ number: item.number.trim(), label: item.label.trim() }));
  return { ...rest, phones, gstin: cleanGstin(form.gstin), ...(includeOwner ? { owner: owner || null } : {}) };
}

const digits = (value) => String(value || '').replace(/\D/g, '');

// Checks the browser can make before saving; the server checks again.
export function customerProblems(form) {
  if (!form.contactName.trim()) return 'Enter the contact person\'s name.';
  if (digits(form.phone).length < 7 || digits(form.phone).length > 15) return 'Enter a valid mobile number.';
  const badNumber = (form.phones || []).find((item) => item.number.trim() && (digits(item.number).length < 7 || digits(item.number).length > 15));
  if (badNumber) return `Enter a valid number${badNumber.label.trim() ? ` for “${badNumber.label.trim()}”` : ''} under Business numbers, or remove it.`;
  if (form.gstin && !inspectGstin(form.gstin).valid) return `GST number: ${inspectGstin(form.gstin).message}`;
  if (form.email && !/^\S+@\S+\.\S+$/.test(form.email)) return 'Enter a valid email address, or leave it empty.';
  return '';
}

// "Business name, GST details, address and mobile number were" — what the GST reply filled in.
function filledText(data) {
  const parts = [!data.contactOnly && 'Business name', !data.contactOnly && 'GST details', !data.contactOnly && 'address', data.phones?.length && `mobile number${data.phones.length > 1 ? 's' : ''}`, data.email && 'email'].filter(Boolean);
  if (parts.length === 1) return `${parts[0][0].toUpperCase()}${parts[0].slice(1)} was`;
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)} were`.replace(/^./, (first) => first.toUpperCase());
}

function GstinBlock({ value, onChange, onUseExisting }) {
  const { user } = useApp() || {};
  const latest = useRef(value);
  latest.current = value;
  const [lookup, setLookup] = useState({ status: 'idle' });
  const lookedUp = useRef(cleanGstin(value.gstin));
  const gstin = cleanGstin(value.gstin);
  const check = gstin ? inspectGstin(gstin) : null;

  useEffect(() => {
    if (!check?.valid) {
      if (!gstin) lookedUp.current = '';
      setLookup({ status: 'idle' });
      return undefined;
    }
    if (lookedUp.current === gstin) return undefined;
    lookedUp.current = gstin;
    let cancelled = false;
    setLookup({ status: 'loading' });
    api.gst(gstin).then((result) => {
      if (cancelled) return;
      setLookup({ status: 'done', result });
      const current = latest.current;
      const fill = (now, next) => (String(now || '').trim() ? now : next || now);
      const patch = { pan: fill(current.pan, result.pan), address: { ...current.address, state: fill(current.address.state, result.state) } };
      if (result.found && result.data) {
        const data = result.data;
        Object.assign(patch, {
          legalName: data.legalName || current.legalName,
          tradeName: data.tradeName || current.tradeName,
          constitution: data.constitution || current.constitution,
          gstStatus: data.status || current.gstStatus,
          gstRegisteredOn: data.registeredOn || current.gstRegisteredOn,
          taxpayerType: data.taxpayerType || current.taxpayerType,
          natureOfBusiness: data.natureOfBusiness?.length ? data.natureOfBusiness : current.natureOfBusiness,
          companyName: fill(current.companyName, data.tradeName || data.legalName || data.companyName),
          gstSource: result.source === 'provider' ? 'provider' : 'customer',
        });
        // Paid GST services can also send the registered mobile numbers and email: the first number
        // fills an empty Mobile, the rest go under Business numbers, and the email fills an empty Email.
        if (result.source === 'provider') {
          const tail = (number) => digits(number).slice(-10);
          const numbers = data.phones || [];
          if (numbers.length && !String(current.phone || '').trim()) patch.phone = numbers[0];
          const known = new Set([patch.phone || current.phone, ...(current.phones || []).map((item) => item.number)].filter(Boolean).map(tail));
          const extra = numbers.filter((number) => !known.has(tail(number))).map((number) => ({ number, label: 'From GST' }));
          if (extra.length) patch.phones = [...(current.phones || []), ...extra].slice(0, 10);
          if (data.email) patch.email = fill(current.email, data.email);
        }
        const address = data.address || {};
        patch.address = Object.fromEntries(Object.entries({ ...current.address, ...patch.address }).map(([key, now]) => [key, key === 'country' ? now : fill(now, address[key])]));
      } else {
        patch.constitution = fill(current.constitution, result.holderType);
        patch.gstSource = 'manual';
      }
      onChange({ ...current, ...patch, address: { ...current.address, ...patch.address } });
    }).catch((error) => { if (!cancelled) setLookup({ status: 'error', message: error.message }); });
    return () => { cancelled = true; };
  }, [gstin, check?.valid]); // eslint-disable-line react-hooks/exhaustive-deps

  const result = lookup.result;
  let status = null;
  if (gstin && !check.valid) {
    status = gstin.length < 15
      ? <p className="gst-status muted">{gstin.length} of 15 characters</p>
      : <p className="gst-status bad"><AlertTriangle size={15} />{check.message}</p>;
  } else if (lookup.status === 'loading') {
    status = <p className="gst-status"><Loader2 size={15} className="spin" />Checking GST records…</p>;
  } else if (lookup.status === 'error') {
    status = <p className="gst-status bad"><AlertTriangle size={15} />{lookup.message}</p>;
  } else if (result?.source === 'provider') {
    status = (
      <div className="gst-found good">
        <BadgeCheck size={18} />
        <div>
          <strong>{result.data.legalName || result.data.tradeName || 'Contact details found'}</strong>
          <span>{[result.data.status && `GST ${result.data.status.toLowerCase()}`, result.data.registeredOn && `registered ${dateLong(result.data.registeredOn)}`, result.state].filter(Boolean).join(' · ')}</span>
          <small>{filledText(result.data)} filled in from GST records{result.cached ? ' (saved copy)' : ''}. {result.data.contactOnly ? 'Type the business name and address below.' : 'Check them below.'}</small>
        </div>
      </div>
    );
  } else if (result?.source === 'customer') {
    const existing = result.existingCustomer;
    status = existing?.visible ? (
      <div className="gst-found info">
        <Info size={18} />
        <div>
          <strong>Already a customer: {existing.name}</strong>
          <small>Their GST details were filled in. To avoid a duplicate, use the saved customer.</small>
        </div>
        {onUseExisting && <Button size="sm" variant="secondary" onClick={() => onUseExisting(existing._id)}>Use this customer</Button>}
      </div>
    ) : (
      <div className="gst-found warn">
        <AlertTriangle size={18} />
        <div>
          <strong>{existing?.name} is already saved{existing?.owner ? ` by ${existing.owner}` : ''}</strong>
          <small>Each GSTIN can be saved once. Ask an Admin to assign that customer to you.</small>
        </div>
      </div>
    );
  } else if (result?.valid) {
    status = (
      <div className="gst-found neutral">
        <CircleCheck size={18} />
        <div>
          <strong>Valid GSTIN · {result.state}</strong>
          <span>PAN {result.pan}{result.holderType ? ` · ${result.holderType}` : ''}</span>
          <small>
            {result.providerError || (user?.role === 'super_admin' && !result.providerReady
              // Opens in a new tab so the customer being typed here is not lost.
              ? <>To fill in the business name and address from this number, <a href="#/admin/settings?tab=gst" target="_blank" rel="noreferrer">connect GST lookup</a> in Platform settings.</>
              : 'Automatic name and address lookup is not switched on, so type them below.')}
          </small>
        </div>
      </div>
    );
  }

  return (
    <div className="gst-block">
      <Input
        label="GST number (GSTIN)"
        value={value.gstin}
        maxLength={18}
        placeholder="e.g. 29ABCDE1234F1Z5"
        inputClassName="mono upper"
        onChange={(event) => onChange({ ...value, gstin: event.target.value.toUpperCase() })}
        hint={!gstin ? 'Optional. Enter it to fill the business name, PAN, state and address automatically.' : undefined}
      />
      {status}
    </div>
  );
}

export const MAX_BUSINESS_NUMBERS = 10;

/** The business's other numbers (office, accounts, the owner…): WhatsApp can go to any of them. */
function BusinessNumbers({ value = [], onChange }) {
  const update = (index, patch) => onChange(value.map((item, position) => (position === index ? { ...item, ...patch } : item)));
  return (
    <div className="biz-numbers span-2">
      <div className="biz-numbers-head">
        <span className="field-label">Business numbers</span>
        <small>Office, accounts or any other number of this business. Each can be picked when sending WhatsApp.</small>
      </div>
      {value.length > 0 && (
        <ul className="biz-number-list">
          {value.map((item, index) => (
            <li key={index} className="biz-number">
              <span className="biz-number-icon" aria-hidden="true"><Phone size={14} /></span>
              <input className="input" value={item.number} inputMode="tel" placeholder="Number, e.g. 98765 43210" maxLength={20}
                aria-label={`Business number ${index + 1}`} onChange={(event) => update(index, { number: event.target.value })} />
              <input className="input" value={item.label} placeholder="Name, e.g. Office" maxLength={40}
                aria-label={`Name of business number ${index + 1}`} onChange={(event) => update(index, { label: event.target.value })} />
              <IconButton icon={X} size="sm" label={`Remove business number ${index + 1}`} onClick={() => onChange(value.filter((_, position) => position !== index))} />
            </li>
          ))}
        </ul>
      )}
      {value.length < MAX_BUSINESS_NUMBERS && (
        <Button variant="secondary" size="sm" icon={Plus} className="biz-number-add" onClick={() => onChange([...value, { number: '', label: '' }])}>
          {value.length ? 'Add another number' : 'Add a number'}
        </Button>
      )}
    </div>
  );
}

export function CustomerForm({ value, onChange, members = [], canAssign = false, sources = [], onUseExisting, showMore = true }) {
  const set = (patch) => onChange({ ...value, ...patch });
  const setAddress = (patch) => onChange({ ...value, address: { ...value.address, ...patch } });
  const [whatsappSame, setWhatsappSame] = useState(!value.whatsapp || value.whatsapp === value.phone);
  const states = INDIAN_STATES.includes(value.address.state) || !value.address.state ? INDIAN_STATES : [value.address.state, ...INDIAN_STATES];

  useEffect(() => {
    if (whatsappSame && value.whatsapp !== value.phone) onChange({ ...value, whatsapp: value.phone });
  }, [whatsappSame, value.phone]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="customer-form">
      <section className="form-section">
        <h3><Building2 size={16} />Business</h3>
        <GstinBlock value={value} onChange={onChange} onUseExisting={onUseExisting} />
        <div className="form-grid two">
          <Input label="Company / business name" value={value.companyName} onChange={(event) => set({ companyName: event.target.value })} placeholder="As the customer calls it" />
          <Input label="Industry" value={value.industry} onChange={(event) => set({ industry: event.target.value })} placeholder="e.g. Real estate, Education" />
          <Input label="Legal name" value={value.legalName} onChange={(event) => set({ legalName: event.target.value })} />
          <Input label="Trade name" value={value.tradeName} onChange={(event) => set({ tradeName: event.target.value })} />
          <Input label="Business type" value={value.constitution} onChange={(event) => set({ constitution: event.target.value })} placeholder="e.g. Private Limited Company" />
          <Input label="PAN" value={value.pan} maxLength={10} inputClassName="mono upper" onChange={(event) => set({ pan: event.target.value.toUpperCase() })} />
          <Input label="Website" value={value.website} onChange={(event) => set({ website: event.target.value })} placeholder="www.example.com" />
          {value.gstStatus && <Input label="GST status" value={`${value.gstStatus}${value.gstRegisteredOn ? ` · since ${dateLong(value.gstRegisteredOn)}` : ''}`} readOnly />}
          <BusinessNumbers value={value.phones || []} onChange={(phones) => set({ phones })} />
        </div>
      </section>

      <section className="form-section">
        <h3><UserRound size={16} />Contact person</h3>
        <div className="form-grid two">
          <Input label="Full name" required value={value.contactName} onChange={(event) => set({ contactName: event.target.value })} autoComplete="off" />
          <Input label="Designation" value={value.designation} onChange={(event) => set({ designation: event.target.value })} placeholder="e.g. Owner, Marketing head" />
          <Input label="Mobile" required value={value.phone} inputMode="tel" onChange={(event) => set({ phone: event.target.value })} placeholder="+91 98765 43210" />
          <Input label="Alternate phone" value={value.altPhone} inputMode="tel" onChange={(event) => set({ altPhone: event.target.value })} />
          <div className="field">
            <div className="field-label-row">
              <span className="field-label">WhatsApp number</span>
              <label className="inline-check"><input type="checkbox" checked={whatsappSame} onChange={(event) => setWhatsappSame(event.target.checked)} />Same as mobile</label>
            </div>
            <div className="input-wrap"><input className="input" value={value.whatsapp} inputMode="tel" disabled={whatsappSame} onChange={(event) => set({ whatsapp: event.target.value })} aria-label="WhatsApp number" /></div>
          </div>
          <Input label="Email" type="email" value={value.email} onChange={(event) => set({ email: event.target.value })} placeholder="name@company.com" />
        </div>
      </section>

      <section className="form-section">
        <h3>Address</h3>
        <div className="form-grid two">
          <Input label="Address line 1" className="span-2" value={value.address.line1} onChange={(event) => setAddress({ line1: event.target.value })} placeholder="Building, floor, street" />
          <Input label="Address line 2" className="span-2" value={value.address.line2} onChange={(event) => setAddress({ line2: event.target.value })} placeholder="Area, landmark" />
          <Input label="City" value={value.address.city} onChange={(event) => setAddress({ city: event.target.value })} />
          <Input label="District" value={value.address.district} onChange={(event) => setAddress({ district: event.target.value })} />
          <Select label="State" value={value.address.state} placeholder="Choose a state" options={states} onChange={(event) => setAddress({ state: event.target.value })} />
          <Input label="PIN code" value={value.address.pincode} inputMode="numeric" maxLength={6} onChange={(event) => setAddress({ pincode: event.target.value.replace(/\D/g, '') })} />
        </div>
      </section>

      {showMore && (
        <section className="form-section">
          <h3>More</h3>
          <div className="form-grid two">
            <div className="field">
              <span className="field-label">Type</span>
              <Segmented value={value.type} onChange={(type) => set({ type })} options={[{ value: 'prospect', label: 'Prospect' }, { value: 'customer', label: 'Customer' }]} />
            </div>
            {sources.length > 0 && <Select label="Source" value={value.source} placeholder="Not set" options={sources} onChange={(event) => set({ source: event.target.value })} />}
            {canAssign && (
              <Select label="Owner" value={value.owner} placeholder="Me" className={cx(!sources.length && 'span-2')}
                options={members.filter((member) => member.isActive !== false).map((member) => ({ value: member._id, label: `${member.firstName} ${member.lastName || ''}`.trim() }))}
                onChange={(event) => set({ owner: event.target.value })} />
            )}
            <TextArea label="Notes" className="span-2" rows={2} value={value.notes} onChange={(event) => set({ notes: event.target.value })} placeholder="Anything the team should know" />
          </div>
        </section>
      )}
    </div>
  );
}
