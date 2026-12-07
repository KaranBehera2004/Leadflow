import { useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, EyeOff, Plus, Search } from 'lucide-react';
import { count, hexToRgba } from '../lib/format';
import { productIcon } from '../lib/meta';
import { lineText, lineValue, rupees } from '../lib/quote';
import { Badge, Button, EmptyState, cx } from './ui';

export function startingPlan(product) {
  const priced = (product.plans || []).filter((plan) => plan.price !== null && plan.price !== undefined);
  return priced.length ? priced.reduce((min, plan) => (plan.price < min.price ? plan : min), priced[0]) : null;
}

const productStyle = (product) => ({ '--product': product.color, '--product-soft': hexToRgba(product.color, 0.1), '--product-line': hexToRgba(product.color, 0.35) });

// A quote line made from a catalog plan or add-on, before it is saved.
export function itemFromPlan(product, plan) {
  return {
    key: `plan:${product._id}:${plan._id}`, kind: 'plan', product: product._id, planRef: plan._id, productName: product.name, name: plan.name,
    caption: plan.caption, unit: plan.unit, listPrice: plan.price ?? null, price: plan.price ?? '', qty: plan.qty || 1, qtyLabel: plan.qtyLabel,
    gst: plan.gst, setupFee: plan.setupFee ?? 0, setupLabel: plan.setupFee ? plan.setupLabel : '',
    details: [...(product.details || []).map(lineText), ...(plan.lines || []).map(lineText)], color: product.color,
    // The card's rates; they can be negotiated for this customer in the quote (listValue keeps the card's).
    rates: (plan.lines || []).map((line) => ({ label: line.label, value: line.value, unit: line.unit, type: line.type, listValue: line.value })),
  };
}

export function itemFromAddOn(product, addOn) {
  return {
    key: `addon:${product._id}:${addOn._id}`, kind: 'addon', product: product._id, planRef: addOn._id, productName: product.name, name: addOn.name,
    caption: 'Add-on', unit: addOn.unit, listPrice: addOn.price ?? null, price: addOn.price ?? '', qty: 1, qtyLabel: '', gst: addOn.gst,
    setupFee: 0, setupLabel: '', details: addOn.items || [], color: product.color,
  };
}

export function ProductCard({ product, selected = 0, onOpen, menu, hidden = false }) {
  const Icon = productIcon(product.icon);
  const from = startingPlan(product);
  const plans = product.plans?.length || 0;
  const addOns = product.addOns?.length || 0;
  return (
    <article className={cx('product-card', selected > 0 && 'selected', hidden && 'is-hidden')} style={productStyle(product)}>
      <button type="button" className="product-hit" onClick={onOpen} aria-label={`${product.name} — see plans and prices`} />
      <div className="product-top">
        <span className="product-icon"><Icon size={20} strokeWidth={2.1} /></span>
        <div className="product-top-right">
          {selected > 0 && <span className="product-selected"><Check size={12} strokeWidth={3} />{selected} added</span>}
          {hidden && <span className="product-hidden" title="Agents do not see this product"><EyeOff size={12} />Hidden</span>}
          {menu && <span className="product-menu">{menu}</span>}
        </div>
      </div>
      <h3>{product.name}</h3>
      <p className="product-tagline">{product.tagline || ' '}</p>
      <div className="product-price">
        {from ? (
          <>
            <small>{plans > 1 ? 'From' : from.caption || 'Price'}</small>
            <strong>{rupees(from.price)}</strong>
            {from.unit && <span>/ {from.unit}</span>}
          </>
        ) : <strong className="on-request">Price on request</strong>}
      </div>
      <div className="product-foot">
        <span>{plans} plan{plans === 1 ? '' : 's'}{addOns ? ` · ${addOns} add-on${addOns === 1 ? '' : 's'}` : ''}</span>
        {product.note && <span className="product-note">{product.note}</span>}
        <ChevronRight size={16} className="product-go" />
      </div>
    </article>
  );
}

// Every plan of one product, side by side like a pricing page.
export function PlanSheet({ product, isSelected, onToggle, onBack, readOnly = false, actions }) {
  const Icon = productIcon(product.icon);
  return (
    <div className="plan-sheet" style={productStyle(product)}>
      <div className="sheet-head">
        {onBack && <button type="button" className="sheet-back" onClick={onBack}><ArrowLeft size={16} />All products</button>}
        <div className="sheet-title">
          <span className="product-icon product-icon-lg"><Icon size={24} strokeWidth={2.1} /></span>
          <div className="sheet-title-text">
            <h2>{product.name}</h2>
            {product.tagline && <p>{product.tagline}</p>}
          </div>
          <div className="sheet-title-side">
            {product.note && <Badge tone="warning">{product.note}</Badge>}
            {actions}
          </div>
        </div>
        {product.details?.length > 0 && (
          <dl className="sheet-details">
            {product.details.map((line, index) => (
              <div key={`${line.label}-${index}`}><dt>{line.label}</dt><dd>{lineValue(line)}</dd></div>
            ))}
          </dl>
        )}
      </div>

      <div className={cx('plan-grid', `plans-${Math.min(product.plans.length, 4)}`)}>
        {product.plans.map((plan) => {
          const selected = isSelected?.('plan', plan._id);
          return (
            <div key={plan._id || plan.name} className={cx('plan-card', selected && 'selected', plan.badge && 'has-badge')}>
              {plan.badge && <span className="plan-badge">{plan.badge}</span>}
              {plan.caption && <p className="plan-caption">{plan.caption}</p>}
              <h3>{plan.name}</h3>
              <div className="plan-price">
                {plan.price !== null && plan.price !== undefined
                  ? <><strong>{rupees(plan.price)}</strong>{plan.unit && <span>/ {plan.unit}</span>}</>
                  : <strong className="on-request">Price on request</strong>}
              </div>
              <div className="plan-tags">
                {plan.gst && <Badge>+ GST</Badge>}
                {plan.qty > 1 && <Badge>{count(plan.qty)} {plan.qtyLabel}</Badge>}
                {plan.qtyLabel && plan.qty <= 1 && <Badge>Priced per {plan.qtyLabel.replace(/s$/, '')}</Badge>}
              </div>
              {plan.setupFee ? <p className="plan-setup"><span>{plan.setupLabel || 'One-time cost'}</span><strong>{rupees(plan.setupFee)}</strong></p> : null}
              {plan.lines?.length > 0 && (
                <ul className="plan-lines">
                  {plan.lines.map((line, index) => <li key={`${line.label}-${index}`}><span>{line.label}</span><strong>{lineValue(line)}</strong></li>)}
                </ul>
              )}
              {plan.note && <p className="plan-note">{plan.note}</p>}
              {!readOnly && (
                <Button variant={selected ? 'chosen' : 'secondary'} block icon={selected ? Check : Plus} onClick={() => onToggle('plan', plan)} className="plan-pick">
                  {selected ? 'Added to quote' : 'Add to quote'}
                </Button>
              )}
            </div>
          );
        })}
      </div>

      {product.addOns?.length > 0 && (
        <div className="addons">
          <h4>Add-ons</h4>
          <div className="addon-grid">
            {product.addOns.map((addOn) => {
              const selected = isSelected?.('addon', addOn._id);
              return (
                <div key={addOn._id || addOn.name} className={cx('addon-card', selected && 'selected')}>
                  <div className="addon-head">
                    <strong>{addOn.name}</strong>
                    <span>{addOn.price !== null && addOn.price !== undefined ? `${rupees(addOn.price)}${addOn.unit ? ` / ${addOn.unit}` : ''}` : 'Price on request'}</span>
                  </div>
                  {addOn.items?.length > 0 && <div className="addon-items">{addOn.items.map((item) => <span key={item}>{item}</span>)}</div>}
                  {!readOnly && (
                    <Button size="sm" variant={selected ? 'chosen' : 'secondary'} icon={selected ? Check : Plus} onClick={() => onToggle('addon', addOn)}>
                      {selected ? 'Added' : 'Add'}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// Product grid that opens into a plan sheet — used when creating a lead and when adding to a quote.
export function CatalogBrowser({ products, items, onChange, emptyAction }) {
  const [openId, setOpenId] = useState('');
  const [query, setQuery] = useState('');
  const open = products.find((product) => product._id === openId);
  const visible = useMemo(() => products.filter((product) => `${product.name} ${product.tagline}`.toLowerCase().includes(query.toLowerCase())), [products, query]);
  const selectedFor = (product) => items.filter((item) => item.product === product._id).length;

  const isSelected = (product) => (kind, ref) => items.some((item) => item.kind === kind && item.product === product._id && item.planRef === ref);
  const toggle = (product) => (kind, entry) => {
    const key = `${kind}:${product._id}:${entry._id}`;
    onChange(items.some((item) => item.key === key)
      ? items.filter((item) => item.key !== key)
      : [...items, kind === 'plan' ? itemFromPlan(product, entry) : itemFromAddOn(product, entry)]);
  };

  if (open) return <PlanSheet product={open} isSelected={isSelected(open)} onToggle={toggle(open)} onBack={() => setOpenId('')} />;
  if (!products.length) return <EmptyState title="The catalog is empty" text="The Business Admin can add products in the Catalog screen." action={emptyAction} />;
  return (
    <div className="catalog-browser">
      {products.length > 6 && (
        <label className="search-box catalog-search">
          <Search size={16} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a product" />
        </label>
      )}
      <div className="product-grid">
        {visible.map((product) => <ProductCard key={product._id} product={product} selected={selectedFor(product)} onOpen={() => setOpenId(product._id)} />)}
      </div>
      {!visible.length && <EmptyState compact title="No product matches" text="Try another name." />}
    </div>
  );
}
