import { useEffect, useState } from 'react';
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronDown, Copy, Eye, EyeOff, FileCog, LayoutGrid, ListFilter, Pencil, Plus, RefreshCcw, Trash2, X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useConfirm, useToast } from '../lib/context';
import { PRODUCT_COLORS, PRODUCT_ICONS } from '../lib/meta';
import { inr } from '../lib/format';
import { isPerUnitPlan, round2, rupees, unitPriceText, volumeWords } from '../lib/quote';
import { navigate } from '../lib/router';
import { PlanSheet, ProductCard } from '../components/Catalog';
import { ColorPicker } from '../components/editors';
import {
  Button, EmptyState, Field, IconButton, Input, Menu, Modal, Notice, PageHeader, Spinner, Toggle, cx,
} from '../components/ui';

const blankLine = () => ({ label: '', value: '', unit: '', type: 'price' });
const blankPlan = () => ({ name: '', caption: '', badge: '', price: '', unit: '', gst: false, setupFee: '', setupLabel: 'One-time cost', qty: 1, qtyLabel: '', lines: [], note: '' });
const blankAddOn = () => ({ name: '', price: '', unit: '', gst: false, items: [] });
const blank = (order) => ({ name: '', tagline: '', icon: 'package', color: PRODUCT_COLORS[order % PRODUCT_COLORS.length], note: '', isActive: true, details: [], plans: [blankPlan()], addOns: [] });

const show = (value) => (value === null || value === undefined ? '' : value);
const toForm = (product) => ({
  name: product.name, tagline: product.tagline || '', icon: product.icon, color: product.color, note: product.note || '', isActive: product.isActive !== false,
  details: (product.details || []).map((line) => ({ ...line })),
  plans: (product.plans || []).map((plan) => ({ ...blankPlan(), ...plan, price: show(plan.price), setupFee: show(plan.setupFee), lines: (plan.lines || []).map((line) => ({ ...line })) })),
  addOns: (product.addOns || []).map((addOn) => ({ ...blankAddOn(), ...addOn, price: show(addOn.price), items: [...(addOn.items || [])] })),
});
const number = (value) => (value === '' || value === null || value === undefined ? null : Number(value));
const toPayload = (form) => ({
  ...form,
  plans: form.plans.map((plan) => ({ ...plan, price: number(plan.price), setupFee: number(plan.setupFee), qty: Number(plan.qty) || 1 })),
  addOns: form.addOns.map((addOn) => ({ ...addOn, price: number(addOn.price) })),
});

function LinesEditor({ lines, onChange, addLabel = 'Add a line' }) {
  const update = (index, patch) => onChange(lines.map((line, position) => (position === index ? { ...line, ...patch } : line)));
  return (
    <div className="lines-editor">
      {lines.length > 0 && (
        <div className="line-row line-head" aria-hidden="true"><span>Label</span><span>Value</span><span>Per</span><span>Kind</span><span /></div>
      )}
      {lines.map((line, index) => (
        <div className="line-row" key={index}>
          <input className="input" value={line.label} placeholder="e.g. Marketing message" onChange={(event) => update(index, { label: event.target.value })} aria-label="Line label" />
          <input className="input" value={line.value} placeholder={line.type === 'price' ? '0.90' : 'Telugu, Hindi'} onChange={(event) => update(index, { value: event.target.value })} aria-label="Line value" />
          <input className="input" value={line.unit} placeholder="message" onChange={(event) => update(index, { unit: event.target.value })} aria-label="Per unit" />
          <select className="input" value={line.type} onChange={(event) => update(index, { type: event.target.value })} aria-label="Line kind">
            <option value="price">₹ price</option>
            <option value="text">Text</option>
          </select>
          <IconButton icon={X} size="sm" label="Remove line" onClick={() => onChange(lines.filter((_, position) => position !== index))} />
        </div>
      ))}
      <Button variant="ghost" size="sm" icon={Plus} onClick={() => onChange([...lines, blankLine()])}>{addLabel}</Button>
    </div>
  );
}

function ChipsInput({ values, onChange, placeholder }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const value = draft.trim();
    if (value && !values.includes(value)) onChange([...values, value]);
    setDraft('');
  };
  return (
    <div className="chips-input">
      {values.map((value) => (
        <span className="chip" key={value}>{value}<button type="button" onClick={() => onChange(values.filter((item) => item !== value))} aria-label={`Remove ${value}`}><X size={12} /></button></span>
      ))}
      <input value={draft} placeholder={placeholder} onChange={(event) => setDraft(event.target.value)} onBlur={add}
        onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); add(); } }} />
    </div>
  );
}

function PlanEditor({ plan, index, total, open, onToggle, onChange, onMove, onDuplicate, onRemove }) {
  const set = (patch) => onChange({ ...plan, ...patch });
  const perUnit = plan.price !== '' && isPerUnitPlan(plan);
  const qtyWords = volumeWords(plan.qty);
  return (
    <div className={cx('plan-editor', open && 'open')}>
      <div className="pe-head">
        <button type="button" className="pe-toggle" onClick={onToggle} aria-expanded={open}>
          <ChevronDown size={16} className="pe-caret" />
          <strong>{plan.name || `Plan ${index + 1}`}</strong>
          <span className="muted">{plan.price === '' ? 'Price on request' : `${perUnit ? unitPriceText({ price: plan.price }) : rupees(plan.price)}${plan.unit ? ` / ${plan.unit}` : ''}`}</span>
          {plan.badge && <em className="pe-badge">{plan.badge}</em>}
        </button>
        <div className="row-actions">
          <IconButton icon={ArrowUp} size="sm" label="Move up" disabled={index === 0} onClick={() => onMove(-1)} />
          <IconButton icon={ArrowDown} size="sm" label="Move down" disabled={index === total - 1} onClick={() => onMove(1)} />
          <IconButton icon={Copy} size="sm" label="Duplicate plan" onClick={onDuplicate} />
          <IconButton icon={Trash2} size="sm" tone="danger" label="Remove plan" disabled={total <= 1} onClick={onRemove} />
        </div>
      </div>
      {open && (
        <div className="pe-body">
          <div className="form-grid three">
            <Input label="Plan name" required value={plan.name} onChange={(event) => set({ name: event.target.value })} placeholder="e.g. Quarterly" />
            <Input label="Caption" value={plan.caption} onChange={(event) => set({ caption: event.target.value })} placeholder="e.g. Rental" hint="Small text above the name." />
            <Input label="Badge" value={plan.badge} onChange={(event) => set({ badge: event.target.value })} placeholder="e.g. Best value" />
            <Input label="Price" type="number" min="0" step="any" prefix="₹" value={plan.price} onChange={(event) => set({ price: event.target.value })} hint="Empty = price on request. Per message: the price of one, e.g. 0.12." />
            <Input label="Per" value={plan.unit} onChange={(event) => set({ unit: event.target.value })} placeholder="month, year, message, SMS" />
            <Field label="GST">
              <Toggle compact checked={plan.gst} onChange={(gst) => set({ gst })} label={plan.gst ? 'Shown as “+ GST”' : 'No GST label'} />
            </Field>
            <Input label="One-time cost" type="number" min="0" step="any" prefix="₹" value={plan.setupFee} onChange={(event) => set({ setupFee: event.target.value })} placeholder="0" />
            <Input label="One-time cost name" value={plan.setupLabel} onChange={(event) => set({ setupLabel: event.target.value })} placeholder="One-time cost (OTC)" />
            <div className="form-grid two tight">
              <Input label="Default qty" type="number" min="0" value={plan.qty} onChange={(event) => set({ qty: event.target.value })} hint={qtyWords || undefined} />
              <Input label="Qty name" value={plan.qtyLabel} onChange={(event) => set({ qtyLabel: event.target.value })} placeholder="users, messages" />
            </div>
          </div>
          {perUnit ? (
            <div className="pe-total" role="status">
              <span>Priced per {plan.unit || 'unit'}: the quote multiplies the price by how many the customer buys.</span>
              <strong>{Number(plan.qty).toLocaleString('en-IN')}{qtyWords ? ` (${qtyWords})` : ''} {plan.qtyLabel} × {unitPriceText({ price: plan.price })} = {inr(round2(Number(plan.price) * Number(plan.qty)))}</strong>
            </div>
          ) : (
            plan.price !== '' && Number(plan.price) > 0 && Number(plan.price) < 10 && Number(plan.qty) <= 1 && (
              <p className="pe-total-tip">Selling per message? Set <b>Default qty</b> to how many (e.g. 100000 for 1 lakh) and the total is worked out.</p>
            )
          )}
          <Field label="What's included" hint="Wallet, per-message rates, free minutes… Price lines show as ₹0.90 / message.">
            <LinesEditor lines={plan.lines} onChange={(lines) => set({ lines })} />
          </Field>
          <Input label="Note" value={plan.note} onChange={(event) => set({ note: event.target.value })} placeholder="Shown at the bottom of the plan (optional)" />
        </div>
      )}
    </div>
  );
}

function ProductEditor({ product, order, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(() => (product ? toForm(product) : blank(order)));
  const [openPlan, setOpenPlan] = useState(product ? -1 : 0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  const setPlans = (plans) => set({ plans });

  const save = async () => {
    if (!form.name.trim()) { setError('Give the product a name.'); return; }
    if (form.plans.some((plan) => !plan.name.trim())) { setError('Every plan needs a name.'); return; }
    setSaving(true);
    setError('');
    try {
      const result = product?._id ? await api.catalog.update(product._id, toPayload(form)) : await api.catalog.create(toPayload(form));
      toast(product?._id ? `${result.product.name} saved` : `${result.product.name} added to the catalog`);
      onSaved(result.product);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const movePlan = (index, delta) => {
    const plans = [...form.plans];
    const [plan] = plans.splice(index, 1);
    plans.splice(index + delta, 0, plan);
    setPlans(plans);
    setOpenPlan(-1);
  };
  const preview = { ...toPayload(form), _id: 'preview', name: form.name || 'Product name', plans: toPayload(form).plans.map((plan, index) => ({ ...plan, _id: `p${index}` })) };

  return (
    <Modal title={product?._id ? `Edit ${product.name}` : 'Add product'} subtitle="Agents see this card when they create a lead." size="xl" onClose={onClose} closeOnBackdrop={false}
      footer={(
        <>
          {error && <span className="composer-error" role="alert">{error}</span>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving}>{product?._id ? 'Save product' : 'Add product'}</Button>
        </>
      )}>
      <div className="pe-layout">
        <div className="pe-form">
          <section className="form-section">
            <h3>Card</h3>
            <div className="form-grid two">
              <Input label="Product name" required value={form.name} onChange={(event) => set({ name: event.target.value })} placeholder="e.g. WhatsApp (WABA)" />
              <Input label="Note on the card" value={form.note} onChange={(event) => set({ note: event.target.value })} placeholder="e.g. Yearly billing only" />
              <Input label="Tagline" className="span-2" value={form.tagline} onChange={(event) => set({ tagline: event.target.value })} placeholder="One line on what it is" />
            </div>
            <div className="pe-look">
              <Field label="Icon">
                <div className="icon-grid" role="radiogroup" aria-label="Icon">
                  {Object.entries(PRODUCT_ICONS).map(([key, Icon]) => (
                    <button key={key} type="button" role="radio" aria-checked={form.icon === key} aria-label={key} className={cx('icon-choice', form.icon === key && 'active')}
                      style={form.icon === key ? { color: form.color, borderColor: form.color } : undefined} onClick={() => set({ icon: key })}>
                      <Icon size={17} />
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Colour">
                <div className="row-gap">
                  <ColorPicker value={form.color} options={PRODUCT_COLORS} onChange={(color) => set({ color })} label="Card colour" />
                  <span className="muted small">{form.color}</span>
                </div>
              </Field>
            </div>
            <Toggle checked={form.isActive} onChange={(isActive) => set({ isActive })} label="Show to agents" description="Hidden products stay in old quotes but cannot be picked for new leads." />
          </section>

          <section className="form-section">
            <h3>Product details</h3>
            <p className="field-hint">Shown above the plans, e.g. Languages — Telugu, Hindi, English.</p>
            <LinesEditor lines={form.details} onChange={(details) => set({ details })} addLabel="Add a detail" />
          </section>

          <section className="form-section">
            <div className="section-head">
              <h3>Plans</h3>
              <Button variant="secondary" size="sm" icon={Plus} disabled={form.plans.length >= 12} onClick={() => { setPlans([...form.plans, blankPlan()]); setOpenPlan(form.plans.length); }}>Add plan</Button>
            </div>
            {form.plans.map((plan, index) => (
              <PlanEditor key={index} plan={plan} index={index} total={form.plans.length} open={openPlan === index}
                onToggle={() => setOpenPlan(openPlan === index ? -1 : index)}
                onChange={(next) => setPlans(form.plans.map((item, position) => (position === index ? next : item)))}
                onMove={(delta) => movePlan(index, delta)}
                onDuplicate={() => { const copy = { ...plan, _id: undefined, name: `${plan.name} (copy)`, lines: plan.lines.map((line) => ({ ...line })) }; setPlans([...form.plans.slice(0, index + 1), copy, ...form.plans.slice(index + 1)]); setOpenPlan(index + 1); }}
                onRemove={() => { setPlans(form.plans.filter((_, position) => position !== index)); setOpenPlan(-1); }} />
            ))}
          </section>

          <section className="form-section">
            <div className="section-head">
              <h3>Add-ons</h3>
              <Button variant="secondary" size="sm" icon={Plus} disabled={form.addOns.length >= 12} onClick={() => set({ addOns: [...form.addOns, blankAddOn()] })}>Add add-on</Button>
            </div>
            {!form.addOns.length && <p className="muted small">Optional extras agents can add to any plan of this product, e.g. AI features.</p>}
            {form.addOns.map((addOn, index) => {
              const update = (patch) => set({ addOns: form.addOns.map((item, position) => (position === index ? { ...item, ...patch } : item)) });
              return (
                <div className="addon-editor" key={index}>
                  <div className="form-grid addon-fields">
                    <Input label="Name" value={addOn.name} onChange={(event) => update({ name: event.target.value })} placeholder="e.g. AI features" />
                    <Input label="Price" type="number" min="0" step="any" prefix="₹" value={addOn.price} onChange={(event) => update({ price: event.target.value })} placeholder="On request" />
                    <Input label="Per" value={addOn.unit} onChange={(event) => update({ unit: event.target.value })} placeholder="user / year" />
                    <Field label="GST"><Toggle compact checked={addOn.gst} onChange={(gst) => update({ gst })} /></Field>
                    <IconButton icon={Trash2} tone="danger" size="sm" label="Remove add-on" onClick={() => set({ addOns: form.addOns.filter((_, position) => position !== index) })} />
                  </div>
                  <Field label="Includes" hint="Press Enter after each item.">
                    <ChipsInput values={addOn.items} onChange={(items) => update({ items })} placeholder="e.g. Transcription" />
                  </Field>
                </div>
              );
            })}
          </section>
        </div>
        <aside className="pe-preview">
          <p className="pe-preview-label">Preview</p>
          <ProductCard product={preview} onOpen={() => {}} hidden={!form.isActive} />
          <p className="muted small">{form.isActive ? 'Agents see this card when they create a lead.' : 'Hidden: agents cannot pick this card.'}</p>
        </aside>
      </div>
    </Modal>
  );
}

export default function CatalogPage() {
  const { business, permissions, refreshWorkspace } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const owner = permissions.canManageCatalog;
  const [products, setProducts] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState('');
  const [busy, setBusy] = useState(false);
  const label = business.catalogSettings?.label || 'Products';

  const load = () => api.catalog.get(owner).then((result) => { setProducts(result.products); setError(''); }).catch((err) => setError(err.message));
  useEffect(() => { load(); }, [owner]); // eslint-disable-line react-hooks/exhaustive-deps

  const replaceProduct = (saved) => setProducts((current) => (current.some((item) => item._id === saved._id) ? current.map((item) => (item._id === saved._id ? saved : item)) : [...current, saved]));

  const loadTemplate = async (replace) => {
    if (replace && !(await confirm({ title: 'Replace the whole catalog?', message: 'Every product here is deleted and the JustConnect cards are loaded fresh. Existing quotes keep their own copy.', confirmLabel: 'Replace catalog', danger: true }))) return;
    setBusy(true);
    try {
      const result = await api.catalog.loadTemplate(replace);
      setProducts(result.products);
      await refreshWorkspace();
      toast(result.added ? `${result.added} JustConnect card${result.added === 1 ? '' : 's'} added` : 'All JustConnect cards are already here', result.added ? 'success' : 'info');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const setVisible = async (product, isActive) => {
    try {
      const result = await api.catalog.setVisible(product._id, isActive);
      replaceProduct(result.product);
      toast(isActive ? `${product.name} is visible to agents` : `${product.name} is hidden from agents`);
    } catch (err) { toast(err.message, 'error'); }
  };

  const move = async (index, delta) => {
    const next = [...products];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    setProducts(next);
    try { await api.catalog.reorder(next.map((product) => product._id)); } catch (err) { toast(err.message, 'error'); load(); }
  };

  const remove = async (product) => {
    if (!(await confirm({ title: `Delete ${product.name}?`, message: 'It disappears from the catalog. Leads that already quoted it keep their copy of the plan and price.', confirmLabel: 'Delete product', danger: true }))) return;
    try {
      const result = await api.catalog.remove(product._id);
      setProducts((current) => current.filter((item) => item._id !== product._id));
      toast(result.quotedIn ? `${product.name} deleted · ${result.quotedIn} lead${result.quotedIn === 1 ? '' : 's'} keep their quote` : `${product.name} deleted`);
    } catch (err) { toast(err.message, 'error'); }
  };

  const duplicate = (product) => setEditing({ product: { ...toForm(product), name: `${product.name} (copy)`, plans: product.plans.map(({ _id, ...plan }) => plan), addOns: product.addOns.map(({ _id, ...addOn }) => addOn) } });

  const viewed = products?.find((product) => product._id === viewing);
  const leadsWith = (product) => navigate(`/leads?product=${product._id}&productName=${encodeURIComponent(product.name)}&status=`);

  const header = (
    <PageHeader
      title={`${label} catalog`}
      subtitle={owner ? `The cards your team picks plans from when creating a ${label} lead. Every price and line is editable.` : `Plans and prices to quote from. Pick them when you create a ${label} lead.`}
      actions={owner && (
        <>
          <Button variant="secondary" icon={FileCog} onClick={() => navigate('/settings/catalog')}>Quotation settings</Button>
          <Menu label="More catalog actions" items={[
            { label: 'Add missing JustConnect cards', icon: RefreshCcw, onClick: () => loadTemplate(false) },
            { label: 'Replace with JustConnect catalog', icon: LayoutGrid, danger: true, onClick: () => loadTemplate(true) },
          ]} />
          <Button icon={Plus} onClick={() => setEditing({ product: null })}>Add product</Button>
        </>
      )}
    />
  );

  if (error) return <>{header}<Notice tone="danger" title="The catalog could not load">{error}</Notice></>;
  if (!products) return <>{header}<Spinner /></>;

  return (
    <div className="catalog-page">
      {viewed ? (
        <PlanSheet product={viewed} readOnly onBack={() => setViewing('')}
          actions={owner && <Button variant="secondary" size="sm" icon={Pencil} onClick={() => setEditing({ product: viewed })}>Edit</Button>} />
      ) : (
        <>
          {header}
          {products.length ? (
            <div className="product-grid">
              {products.map((product, index) => (
                <ProductCard key={product._id} product={product} hidden={!product.isActive} onOpen={() => setViewing(product._id)}
                  menu={owner && (
                    <Menu label={`${product.name} actions`} size="sm" items={[
                      { label: 'Edit', icon: Pencil, onClick: () => setEditing({ product }) },
                      { label: 'Duplicate', icon: Copy, onClick: () => duplicate(product) },
                      product.isActive ? { label: 'Hide from agents', icon: EyeOff, onClick: () => setVisible(product, false) } : { label: 'Show to agents', icon: Eye, onClick: () => setVisible(product, true) },
                      { label: 'Leads with this product', icon: ListFilter, onClick: () => leadsWith(product) },
                      { divider: true },
                      index > 0 && { label: 'Move earlier', icon: ArrowLeft, onClick: () => move(index, -1) },
                      index < products.length - 1 && { label: 'Move later', icon: ArrowRight, onClick: () => move(index, 1) },
                      { divider: true },
                      { label: 'Delete', icon: Trash2, danger: true, onClick: () => remove(product) },
                    ].filter(Boolean)} />
                  )} />
              ))}
              {owner && (
                <button type="button" className="product-card add-card" onClick={() => setEditing({ product: null })}>
                  <Plus size={22} />
                  <strong>Add product</strong>
                  <span>Plans, prices, add-ons</span>
                </button>
              )}
            </div>
          ) : (
            <div className="card">
              <EmptyState icon={LayoutGrid} title="The catalog is empty"
                text={owner ? 'Start from the JustConnect cards (WhatsApp, Cloud Telephony, SMS, RCS, AI Voice Bots, OBD and more) and edit them, or add your own products.' : 'Your Business Admin has not added products yet.'}
                action={owner && (
                  <div className="row-gap">
                    <Button icon={LayoutGrid} loading={busy} onClick={() => loadTemplate(false)}>Load the JustConnect catalog</Button>
                    <Button variant="secondary" icon={Plus} onClick={() => setEditing({ product: null })}>Add a product</Button>
                  </div>
                )} />
            </div>
          )}
          {owner && products.some((product) => !product.isActive) && (
            <p className="muted small catalog-foot"><EyeOff size={13} /> Hidden products are visible only to you. Agents cannot pick them for new leads.</p>
          )}
        </>
      )}
      {editing && (
        <ProductEditor product={editing.product} order={products.length} onClose={() => setEditing(null)}
          onSaved={(saved) => { replaceProduct(saved); if (viewing && saved._id !== viewing) setViewing(''); }} />
      )}
    </div>
  );
}
