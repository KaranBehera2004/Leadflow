import { Plus, X } from 'lucide-react';
import { inr } from '../lib/format';
import { computeQuote, lineAmount } from '../lib/quote';
import { Badge, Button, IconButton, cx } from './ui';

const numeric = (items) => items.map((item) => ({ ...item, price: Number(item.price) || 0, qty: Number(item.qty) || 0, setupFee: Number(item.setupFee) || 0 }));

export function quoteFor(items, gstRate) {
  return computeQuote(numeric(items), gstRate);
}

export function QuoteTotals({ quote }) {
  return (
    <dl className="quote-totals">
      <div><dt>Subtotal</dt><dd>{inr(quote.subtotal)}</dd></div>
      {quote.oneTime > 0 && <div><dt>One-time charges</dt><dd>{inr(quote.oneTime)}</dd></div>}
      {quote.tax > 0 && <div><dt>GST {quote.gstRate}% on {inr(quote.taxable)}</dt><dd>{inr(quote.tax)}</dd></div>}
      <div className="quote-grand"><dt>Total</dt><dd>{inr(quote.total)}</dd></div>
    </dl>
  );
}

const describe = (item) => [item.kind === 'addon' ? 'Add-on' : item.kind === 'custom' ? 'Custom item' : item.caption, item.unit && `per ${item.unit}`].filter(Boolean).join(' · ');

// Quote lines with quantity, rate and one-time cost. Rates are locked when the person may not change
// prices — except "price on request" lines, which always need a number.
export function QuoteEditor({ items, onChange, gstRate = 18, canEditPrices = true, readOnly = false, onAddProducts, onAddCustom }) {
  const quote = quoteFor(items, gstRate);
  const update = (index, patch) => onChange(items.map((item, position) => (position === index ? { ...item, ...patch } : item)));
  const remove = (index) => onChange(items.filter((_, position) => position !== index));

  if (readOnly) {
    return (
      <div className="quote">
        <div className="quote-table" role="table" aria-label="Quote">
          <div className="qt-row qt-headrow" role="row">
            <span role="columnheader">Item</span><span role="columnheader">Qty</span><span role="columnheader">Rate</span><span role="columnheader">Amount</span>
          </div>
          {items.map((item, index) => (
            <div className="qt-row" role="row" key={item._id || item.key || index}>
              <span role="cell" className="qt-item">
                <i className="ql-swatch" style={{ background: item.color || 'var(--faint)' }} />
                <span>
                  <strong>{item.productName ? `${item.productName} — ${item.name}` : item.name}</strong>
                  <small>{describe(item)}{item.setupFee > 0 ? ` · ${item.setupLabel || 'One-time'} ${inr(item.setupFee)}` : ''}</small>
                </span>
                {item.gst && <Badge>+ GST</Badge>}
              </span>
              <span role="cell" className="num">{Number(item.qty).toLocaleString('en-IN')}{item.qtyLabel ? ` ${item.qtyLabel}` : ''}</span>
              <span role="cell" className="num">{item.listPrice === null && !Number(item.price) ? <em className="muted">On request</em> : inr(item.price)}</span>
              <span role="cell" className="num strong">{item.listPrice === null && !Number(item.price) ? '—' : inr(lineAmount(item))}</span>
            </div>
          ))}
        </div>
        <QuoteTotals quote={quote} />
      </div>
    );
  }

  return (
    <div className="quote">
      <div className="quote-lines">
        {items.map((item, index) => {
          const priceLocked = !canEditPrices && item.kind !== 'custom' && item.listPrice !== null && item.listPrice !== undefined;
          const discounted = item.listPrice !== null && item.listPrice !== undefined && item.price !== '' && Number(item.price) !== Number(item.listPrice);
          return (
            <div className="quote-line" key={item._id || item.key || index}>
              <div className="ql-main">
                <i className="ql-swatch" style={{ background: item.color || 'var(--faint)' }} />
                <div className="ql-name">
                  {item.kind === 'custom' ? (
                    <input className="ql-custom-name" value={item.name} placeholder="Item name" disabled={!canEditPrices} onChange={(event) => update(index, { name: event.target.value })} aria-label="Item name" />
                  ) : (
                    <strong>{item.productName ? `${item.productName} — ${item.name}` : item.name}</strong>
                  )}
                  <small>{describe(item) || ' '}</small>
                </div>
                <div className="ql-tags">
                  {item.kind === 'custom' ? (
                    <button type="button" className={cx('gst-chip', item.gst && 'on')} disabled={!canEditPrices} onClick={() => update(index, { gst: !item.gst })} aria-pressed={item.gst}>+ GST</button>
                  ) : item.gst && <Badge>+ GST</Badge>}
                </div>
                <IconButton icon={X} label="Remove line" size="sm" onClick={() => remove(index)} />
              </div>
              <div className="ql-fields">
                <label className="ql-field">
                  <span>Qty{item.qtyLabel ? ` (${item.qtyLabel})` : ''}</span>
                  <input type="number" min="0" step="any" inputMode="decimal" value={item.qty} onChange={(event) => update(index, { qty: event.target.value })} />
                </label>
                <label className={cx('ql-field', priceLocked && 'locked')}>
                  <span>Rate (₹){discounted ? <em> list {inr(item.listPrice)}</em> : ''}</span>
                  <input type="number" min="0" step="any" inputMode="decimal" value={item.price} disabled={priceLocked}
                    placeholder={item.listPrice === null ? 'On request' : ''} onChange={(event) => update(index, { price: event.target.value })}
                    title={priceLocked ? 'Your Business Admin has locked catalog prices' : undefined} />
                </label>
                {(Number(item.setupFee) > 0 || item.setupLabel) && (
                  <label className={cx('ql-field', !canEditPrices && 'locked')}>
                    <span>{item.setupLabel || 'One-time'} (₹)</span>
                    <input type="number" min="0" step="any" inputMode="decimal" value={item.setupFee} disabled={!canEditPrices} onChange={(event) => update(index, { setupFee: event.target.value })} />
                  </label>
                )}
                <div className="ql-amount"><span>Amount</span><strong>{item.listPrice === null && !Number(item.price) ? <em className="muted">On request</em> : inr(lineAmount({ price: Number(item.price) || 0, qty: Number(item.qty) || 0 }))}</strong></div>
              </div>
            </div>
          );
        })}
        {!items.length && <p className="quote-empty">No items yet.</p>}
      </div>
      {(onAddProducts || onAddCustom) && (
        <div className="quote-add">
          {onAddProducts && <Button variant="secondary" size="sm" icon={Plus} onClick={onAddProducts}>Add from catalog</Button>}
          {onAddCustom && canEditPrices && <Button variant="ghost" size="sm" icon={Plus} onClick={onAddCustom}>Add custom line</Button>}
        </div>
      )}
      <QuoteTotals quote={quote} />
    </div>
  );
}

export const customLine = () => ({ key: `custom:${Date.now()}`, kind: 'custom', name: '', unit: '', listPrice: null, price: '', qty: 1, gst: true, setupFee: 0, setupLabel: '', details: [] });

// What the API expects for each line.
export const itemsPayload = (items) => items.map((item) => (item._id
  ? {
    _id: item._id, qty: item.qty, price: item.price === '' ? null : item.price, setupFee: item.setupFee, note: item.note,
    ...(item.kind === 'custom' ? { name: item.name, unit: item.unit, gst: item.gst } : {}),
  }
  : item.kind === 'custom'
    ? { kind: 'custom', name: item.name, unit: item.unit, price: item.price === '' ? 0 : item.price, qty: item.qty, gst: item.gst, setupFee: item.setupFee }
    : { kind: item.kind, product: item.product, planRef: item.planRef, qty: item.qty, price: item.price === '' ? null : item.price, setupFee: item.setupFee }));
