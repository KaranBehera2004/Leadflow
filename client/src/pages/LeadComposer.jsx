import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Building2, Check, LayoutGrid, PenLine, Search, ShoppingBag, UserRoundPlus, UsersRound, X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useConfirm, useToast } from '../lib/context';
import { customerName, fromInput, inr, namesText, personName, quickDate } from '../lib/format';
import { PRIORITIES, productIcon } from '../lib/meta';
import { navigate } from '../lib/router';
import { FollowUpPicker } from '../components/Activity';
import { CatalogBrowser } from '../components/Catalog';
import { CustomerForm, customerPayload, customerProblems, emptyCustomer } from '../components/CustomerForm';
import { QuoteEditor, QuoteTotals, customLine, discountPayload, itemsPayload, quoteFor } from '../components/QuoteEditor';
import {
  Badge, Button, EmptyState, IconButton, Input, Modal, Notice, Segmented, Select, Spinner, TextArea, cx,
} from '../components/ui';

function useDebounced(value, delay) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function CustomerPicker({ selected, onSelect }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const q = useDebounced(query, 250);
  useEffect(() => {
    let cancelled = false;
    api.customers.list({ q, limit: 8 }).then((result) => { if (!cancelled) setResults(result.customers); }).catch(() => { if (!cancelled) setResults([]); });
    return () => { cancelled = true; };
  }, [q]);

  if (selected) {
    return (
      <div className="picked-customer">
        <span className="cust-mark"><Building2 size={18} /></span>
        <div>
          <strong>{customerName(selected)}</strong>
          <small>{[selected.contactName, selected.phone, selected.gstin, selected.address?.city].filter(Boolean).join(' · ')}</small>
        </div>
        <Button variant="secondary" size="sm" onClick={() => onSelect(null)}>Change</Button>
      </div>
    );
  }
  return (
    <div className="cust-picker">
      <label className="search-box">
        <Search size={16} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by company, contact, phone or GSTIN" autoFocus aria-label="Search customers" />
      </label>
      {!results ? <Spinner inline /> : results.length ? (
        <ul className="cust-results">
          {results.map((customer) => (
            <li key={customer._id}>
              <button type="button" onClick={() => onSelect(customer)}>
                <span className="cust-mark sm"><Building2 size={15} /></span>
                <span className="cust-result-text">
                  <strong>{customerName(customer)}</strong>
                  <small>{[customer.companyName && customer.contactName, customer.phone, customer.address?.city].filter(Boolean).join(' · ')}</small>
                </span>
                {customer.gstin && <span className="mono small muted">{customer.gstin}</span>}
                <Badge tone={customer.type === 'customer' ? 'success' : 'neutral'}>{customer.type === 'customer' ? 'Customer' : 'Prospect'}</Badge>
              </button>
            </li>
          ))}
        </ul>
      ) : <EmptyState compact title={query ? 'No customer matches' : 'No customers yet'} text="Switch to New customer to add them." />}
    </div>
  );
}

function QuoteTray({ items, onChange, gstRate, discount, canNegotiate }) {
  const quote = quoteFor(items, gstRate, discount);
  return (
    <aside className="tray">
      <div className="tray-head"><ShoppingBag size={16} /><strong>Quote</strong><span className="muted">{items.length} line{items.length === 1 ? '' : 's'}</span></div>
      {items.length ? (
        <ul className="tray-list">
          {items.map((item) => (
            <li key={item.key}>
              <i style={{ background: item.color || 'var(--faint)' }} />
              <span>
                <strong>{item.productName}</strong>
                <small>{item.name}{item.price === '' || item.price === null ? ' · price on request' : ` · ${inr(item.price)}${item.unit ? ` / ${item.unit}` : ''}`}</small>
              </span>
              <IconButton icon={X} size="sm" label={`Remove ${item.name}`} onClick={() => onChange(items.filter((other) => other.key !== item.key))} />
            </li>
          ))}
        </ul>
      ) : <p className="tray-empty">Open a product card and add plans. They collect here.</p>}
      {items.length > 0 && <QuoteTotals quote={quote} discount={discount} />}
      {canNegotiate && (
        <p className="tray-tip">
          <strong>Negotiated a different price?</strong> Add the plan here, then change its price, rates and discount for this customer in <em>Review &amp; create</em>. The card prices stay the same.
        </p>
      )}
    </aside>
  );
}

export default function LeadComposer({ type: initialType, customer: initialCustomer, onClose }) {
  const { business, permissions, user, bumpData } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const labels = { catalog: business.catalogSettings?.label || 'Products', other: business.catalogSettings?.otherLabel || 'Others' };
  const catalogOn = business.features.catalog || user.role === 'super_admin';
  const gstRate = business.catalogSettings?.gstRate ?? 18;

  const [type, setType] = useState(catalogOn ? initialType || '' : 'other');
  const [step, setStep] = useState(() => (catalogOn && !initialType ? 'type' : (initialType === 'other' || !catalogOn ? 'requirement' : 'products')));
  const [products, setProducts] = useState(null);
  const [items, setItems] = useState([]);
  // The extra discount on the whole quote ({ kind, value, label }), or null.
  const [discount, setDiscount] = useState(null);
  const [requirement, setRequirement] = useState('');
  const [estimate, setEstimate] = useState('');
  const [mode, setMode] = useState(initialCustomer ? 'existing' : 'new');
  const [existing, setExisting] = useState(initialCustomer || null);
  const [customer, setCustomer] = useState(emptyCustomer);
  const [members, setMembers] = useState([]);
  const [details, setDetails] = useState({
    title: '', priority: 'warm', source: '', assignedTo: '', expectedCloseDate: '', nextFollowUpAt: quickDate('tomorrow').toISOString(), followUpNote: '', note: '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const setDetail = (patch) => setDetails((current) => ({ ...current, ...patch }));

  useEffect(() => {
    if (catalogOn) api.catalog.get().then((result) => setProducts(result.products)).catch(() => setProducts([]));
    if (permissions.canAssign) api.users.list().then((result) => setMembers(result.users.filter((member) => member.isActive !== false))).catch(() => {});
  }, [catalogOn, permissions.canAssign]);

  const steps = useMemo(() => [
    catalogOn && { id: 'type', label: 'Lead type' },
    type === 'other' ? { id: 'requirement', label: 'Requirement' } : { id: 'products', label: `${labels.catalog} plans` },
    { id: 'customer', label: 'Customer' },
    { id: 'details', label: 'Review & create' },
  ].filter(Boolean), [catalogOn, type, labels.catalog]);
  const index = steps.findIndex((item) => item.id === step);
  useEffect(() => {
    const stepper = document.querySelector('.composer-modal .stepper');
    if (!stepper) return undefined;
    const revealStep = () => stepper.querySelector('li.current')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    revealStep();
    const observer = new ResizeObserver(revealStep);
    observer.observe(stepper);
    return () => observer.disconnect();
  }, [step]);

  const problem = () => {
    if (step === 'type' && !type) return 'Choose the kind of lead.';
    if (step === 'products' && !items.length) return 'Add at least one plan to the quote.';
    if (step === 'requirement' && !requirement.trim()) return 'Describe what the customer needs.';
    if (step === 'customer') {
      if (mode === 'existing') return existing ? '' : 'Choose the customer, or add a new one.';
      return customerProblems(customer);
    }
    if (step === 'details' && type === 'catalog' && !items.length) return 'Add at least one plan to the quote.';
    if (step === 'details' && items.some((item) => item.kind === 'custom' && !String(item.name).trim())) return 'Give every custom line a name.';
    return '';
  };

  const go = (target) => { setError(''); setStep(target); document.querySelector('.composer-modal .modal-body')?.scrollTo({ top: 0 }); };
  const next = () => {
    const issue = problem();
    if (issue) { setError(issue); return; }
    if (index < steps.length - 1) go(steps[index + 1].id);
    else submit();
  };
  const back = () => (index > 0 ? go(steps[index - 1].id) : requestClose());

  const chooseType = (value) => {
    setType(value);
    if (value === 'other') setItems([]);
    setError('');
    setStep(value === 'other' ? 'requirement' : 'products');
  };

  const useExisting = async (id) => {
    try {
      const result = await api.customers.get(id);
      setExisting(result.customer);
      setMode('existing');
      toast(`Using the saved customer ${customerName(result.customer)}`, 'info');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      const body = {
        type,
        title: details.title.trim(),
        requirement: requirement.trim(),
        items: itemsPayload(items),
        discount: items.length ? discountPayload(discount) : null,
        priority: details.priority,
        source: details.source,
        expectedCloseDate: details.expectedCloseDate ? fromInput(`${details.expectedCloseDate}T12:00`) : null,
        nextFollowUpAt: details.nextFollowUpAt || null,
        followUpNote: details.nextFollowUpAt ? details.followUpNote : '',
        note: details.note.trim(),
        ...(permissions.canAssign && details.assignedTo ? { assignedTo: details.assignedTo } : {}),
        ...(type === 'other' && !items.length ? { value: Number(estimate) || 0 } : {}),
        ...(mode === 'existing' ? { customerId: existing._id } : { customer: customerPayload(customer) }),
      };
      const { lead, emailing = [] } = await api.leads.create(body);
      toast(lead.discountApproval?.status === 'pending' ? 'Lead created. Discount sent for approval; quotation is blocked until approval.' : `Lead created — ${lead.title}`);
      if (emailing.length) toast(`Its details are being emailed to ${namesText(emailing)}`, 'info');
      bumpData();
      onClose();
      navigate(`/leads/${lead._id}`);
    } catch (err) {
      setError(err.data?.existingCustomer?.visible ? `${err.message} Use "Existing customer" to pick them.` : err.message);
    } finally {
      setSaving(false);
    }
  };

  // Closing with something typed in asks first, so a stray Escape does not lose the work.
  const requestClose = async () => {
    const started = items.length || requirement.trim() || estimate || customer.contactName.trim() || customer.gstin || customer.phone.trim();
    if (!started || await confirm({ title: 'Discard this lead?', message: 'What you entered here will be lost.', confirmLabel: 'Discard', danger: true })) onClose();
  };

  const quote = quoteFor(items, gstRate, discount);
  const ownerOptions = members.map((member) => ({ value: member._id, label: `${personName(member)}${member._id === user._id ? ' (me)' : ''}` }));

  const header = (
    <div className="composer-head">
      <div className="composer-title">
        <h2>New lead</h2>
        <ol className="stepper">
          {steps.map((item, position) => (
            <li key={item.id} className={cx(position < index && 'done', position === index && 'current')}>
              <button type="button" disabled={position >= index} onClick={() => go(item.id)}>
                <span>{position < index ? <Check size={12} strokeWidth={3} /> : position + 1}</span>{item.label}
              </button>
            </li>
          ))}
        </ol>
      </div>
      <IconButton icon={X} label="Close" onClick={requestClose} />
    </div>
  );

  const summary = type === 'catalog' && items.length
    ? <><strong>{inr(quote.total)}</strong> {quote.tax > 0 ? 'incl. GST' : 'total'} · {items.length} line{items.length === 1 ? '' : 's'}</>
    : type === 'other' && estimate ? <><strong>{inr(estimate)}</strong> estimated</> : null;

  return (
    <Modal size="full" className="composer-modal" header={header} onClose={requestClose} closeOnBackdrop={false}
      footer={(
        <>
          <span className="composer-summary">
            {summary}
            {step !== 'customer' && step !== 'type' && (mode === 'existing' ? existing : customer.contactName) && (
              <span className="muted">{summary ? ' · ' : ''}for {mode === 'existing' ? customerName(existing) : customer.companyName || customer.contactName}</span>
            )}
          </span>
          {error && <span className="composer-error" role="alert">{error}</span>}
          <Button variant="secondary" icon={index > 0 ? ArrowLeft : undefined} onClick={back}>{index > 0 ? 'Back' : 'Cancel'}</Button>
          <Button onClick={next} loading={saving} iconRight={index < steps.length - 1 ? ArrowRight : Check}>
            {index < steps.length - 1 ? 'Continue' : 'Create lead'}
          </Button>
        </>
      )}>
      {step === 'type' && (
        <div className="type-step">
          <p className="step-intro">What is this lead about?</p>
          <div className="type-cards">
            <button type="button" className={cx('type-card', type === 'catalog' && 'active')} onClick={() => chooseType('catalog')}>
              <span className="type-icon"><LayoutGrid size={22} /></span>
              <strong>{labels.catalog}</strong>
              <p>Pick plans from the product cards — the quote with GST is worked out for you.</p>
              {products?.length > 0 && (
                <span className="type-products">
                  {products.slice(0, 8).map((product) => {
                    const Icon = productIcon(product.icon);
                    return <i key={product._id} style={{ color: product.color, background: `${product.color}17` }} title={product.name}><Icon size={14} /></i>;
                  })}
                  {products.length > 8 && <em>+{products.length - 8}</em>}
                </span>
              )}
              {products && !products.length && <span className="muted small">The catalog is empty — ask your Business Admin to add products.</span>}
              <span className="type-go">Choose<ArrowRight size={15} /></span>
            </button>
            <button type="button" className={cx('type-card', type === 'other' && 'active')} onClick={() => chooseType('other')}>
              <span className="type-icon alt"><PenLine size={22} /></span>
              <strong>{labels.other}</strong>
              <p>Any other requirement. Describe it in your own words and add an estimated value.</p>
              <span className="type-go">Choose<ArrowRight size={15} /></span>
            </button>
          </div>
        </div>
      )}

      {step === 'products' && (
        <div className="products-step">
          <div className="products-main">
            {!products ? <Spinner /> : <CatalogBrowser products={products} items={items} onChange={(value) => { setItems(value); setError(''); }} />}
          </div>
          <QuoteTray items={items} onChange={setItems} gstRate={gstRate} discount={discount} canNegotiate={permissions.canEditPrices} />
        </div>
      )}

      {step === 'requirement' && (
        <div className="narrow-step">
          <p className="step-intro">What does the customer need?</p>
          <TextArea label="Requirement" required rows={7} value={requirement} autoFocus onChange={(event) => { setRequirement(event.target.value); setError(''); }}
            placeholder="For example: 20-seat call centre set-up with IVR and call recording, starting next month. Budget around ₹2 lakh." />
          <Input label="Estimated value" type="number" min="0" prefix="₹" value={estimate} onChange={(event) => setEstimate(event.target.value)}
            hint="Before GST. You can build a proper quote later from the lead." />
        </div>
      )}

      {step === 'customer' && (
        <div className="narrow-step wide">
          <div className="customer-step-head">
            <p className="step-intro">Who is the customer?</p>
            <Segmented value={mode} onChange={(value) => { setMode(value); setError(''); }}
              options={[{ value: 'new', label: 'New customer', icon: UserRoundPlus }, { value: 'existing', label: 'Existing customer', icon: UsersRound }]} />
          </div>
          {mode === 'existing'
            ? <CustomerPicker selected={existing} onSelect={(value) => { setExisting(value); setError(''); }} />
            : <CustomerForm value={customer} onChange={(value) => { setCustomer(value); setError(''); }} showMore={false} onUseExisting={useExisting} />}
        </div>
      )}

      {step === 'details' && (
        <div className="details-step">
          <div className="details-main">
            {type === 'catalog' ? (
              <section className="form-section">
                <h3>Quote</h3>
                <QuoteEditor items={items} onChange={setItems} gstRate={gstRate} canEditPrices={permissions.canEditPrices}
                  discount={discount} onDiscountChange={setDiscount}
                  onAddProducts={() => go('products')} onAddCustom={() => setItems([...items, customLine()])} />
                {permissions.canEditPrices
                  ? <p className="field-hint">Negotiated with the customer? Change a line’s rate or its plan rates (only this quote changes, the card stays the same), give a discount in % or ₹, or use “Add discount on total”. The quotation shows what you agreed.</p>
                  : <p className="field-hint">Catalog prices and discounts are locked by your Business Admin. Fill in prices marked “On request”.</p>}
              </section>
            ) : (
              <section className="form-section">
                <h3>Requirement</h3>
                <p className="prewrap req-preview">{requirement}</p>
                <p className="muted small">Estimated value: {estimate ? inr(estimate) : 'not given'} · <button type="button" className="link-btn" onClick={() => go('requirement')}>Edit</button></p>
              </section>
            )}
            {type === 'catalog' && (
              <TextArea label="Notes on the requirement" rows={3} value={requirement} onChange={(event) => setRequirement(event.target.value)}
                placeholder="Anything else the customer asked for (optional)" />
            )}
          </div>
          <aside className="details-side">
            <section className="form-section">
              <h3>Lead</h3>
              <Input label="Title" value={details.title} maxLength={160} onChange={(event) => setDetail({ title: event.target.value })}
                placeholder={type === 'catalog' && items.length ? [...new Set(items.filter((item) => item.kind !== 'addon').map((item) => item.productName))].slice(0, 2).join(' + ') : 'Made from the requirement'}
                hint="Leave empty to name it after the products." />
              <div className="field">
                <span className="field-label">Priority</span>
                <Segmented value={details.priority} onChange={(priority) => setDetail({ priority })} options={PRIORITIES.map((item) => ({ value: item.key, label: item.label }))} />
              </div>
              <div className="form-grid two">
                <Select label="Source" value={details.source} placeholder="Not set" options={business.sources || []} onChange={(event) => setDetail({ source: event.target.value })} />
                <Input label="Expected close" type="date" value={details.expectedCloseDate} onChange={(event) => setDetail({ expectedCloseDate: event.target.value })} />
              </div>
              {permissions.canAssign && (
                <Select label="Assign to" value={details.assignedTo} placeholder={user.role === 'super_admin' ? 'Unassigned' : 'Me'} options={ownerOptions}
                  onChange={(event) => setDetail({ assignedTo: event.target.value })} />
              )}
            </section>
            <section className="form-section">
              <h3>First follow-up</h3>
              <FollowUpPicker value={details.nextFollowUpAt} onChange={(nextFollowUpAt) => setDetail({ nextFollowUpAt })} />
              {details.nextFollowUpAt && (
                <input className="input" value={details.followUpNote} onChange={(event) => setDetail({ followUpNote: event.target.value })} placeholder="What is the follow-up for? (optional)" aria-label="Follow-up note" />
              )}
            </section>
            <TextArea label="Internal note" rows={2} value={details.note} onChange={(event) => setDetail({ note: event.target.value })} placeholder="Shows in the lead's activity (optional)" />
            {mode === 'new' && customer.gstin && <Notice tone="info">The customer is saved with GSTIN <span className="mono">{customer.gstin}</span>.</Notice>}
          </aside>
        </div>
      )}
      {step === 'details' && type === 'catalog' && !items.length && (
        <Notice tone="warning" action={<Button size="sm" variant="secondary" onClick={() => go('products')}>Add plans</Button>}>The quote is empty.</Notice>
      )}
    </Modal>
  );
}
