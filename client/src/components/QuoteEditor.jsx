import { useState } from 'react';
import { ChevronRight, Plus, RotateCcw, Tag, X } from 'lucide-react';
import { inr } from '../lib/format';
import {
  computeQuote, discountText, hasDiscount, lineAmount, lineDiscount, lineGross, lineValue, priceNegotiated, rateMoney, rateNegotiated, round2, volumeWords,
} from '../lib/quote';
import { useApp } from '../lib/context';
import { Badge, Button, IconButton, Notice, cx } from './ui';

const numeric = (items) => items.map((item) => ({
  ...item, price: Number(item.price) || 0, qty: Number(item.qty) || 0, setupFee: Number(item.setupFee) || 0, discount: Number(item.discount) || 0,
}));

// The extra discount on the whole quote as the maths wants it ({ kind, value }), from a draft whose value may be typed text.
const numericDiscount = (discount) => (discount ? { kind: discount.kind === 'amount' ? 'amount' : 'percent', value: Number(discount.value) || 0 } : null);

export function quoteFor(items, gstRate, discount = null) {
  return computeQuote(numeric(items), gstRate, numericDiscount(discount));
}

/** "Discount (10%)", or the name the quotation gives it, such as "Festive offer (10%)". */
export function discountName(discount) {
  const name = String(discount?.label || '').trim() || 'Discount';
  return discount?.kind === 'amount' ? name : `${name} (${round2(discount?.value)}%)`;
}

export function QuoteTotals({ quote, discount }) {
  return (
    <dl className="quote-totals">
      <div><dt>Subtotal</dt><dd>{inr(quote.subtotal)}</dd></div>
      {quote.oneTime > 0 && <div><dt>One-time charges</dt><dd>{inr(quote.oneTime)}</dd></div>}
      {quote.extraDiscount > 0 && <div className="quote-less"><dt>{discountName(discount)}</dt><dd>− {inr(quote.extraDiscount)}</dd></div>}
      {quote.tax > 0 && <div><dt>GST {quote.gstRate}% on {inr(quote.taxable)}</dt><dd>{inr(quote.tax)}</dd></div>}
      <div className="quote-grand"><dt>Total</dt><dd>{inr(quote.total)}</dd></div>
      {quote.discount > 0 && <div className="quote-saving"><dt><Tag size={13} aria-hidden="true" />Discount given</dt><dd>{inr(quote.discount)}</dd></div>}
    </dl>
  );
}

/** The GST on one line: its amount after its discount, plus its one-time cost, at the rate, when the line has GST. */
const lineGst = (item, rate) => round2((lineAmount(item) + item.setupFee) * (Number(rate) || 0) / 100);

const describe = (item) => [item.kind === 'addon' ? 'Add-on' : item.kind === 'custom' ? 'Custom item' : item.caption, item.unit && `per ${item.unit}`].filter(Boolean).join(' · ');

const onRequest = (item) => item.listPrice === null && !Number(item.price);

// A discount box: the number, and whether it is a percentage or rupees.
function DiscountField({ label = 'Discount', kind, value, onChange, disabled = false, title }) {
  const current = kind === 'amount' ? 'amount' : 'percent';
  return (
    <div className={cx('ql-field', 'ql-disc', disabled && 'locked')} title={title}>
      <span>{label}</span>
      <div className="ql-disc-box">
        <input type="number" min="0" max={current === 'percent' ? 100 : undefined} step="any" inputMode="decimal" placeholder="0"
          value={value ?? ''} disabled={disabled} aria-label={`${label} in ${current === 'percent' ? 'percent' : 'rupees'}`}
          onChange={(event) => onChange({ value: event.target.value })} />
        <div className="ql-disc-kind" role="radiogroup" aria-label={`${label} as`}>
          {[['percent', '%', 'Percent'], ['amount', '₹', 'Rupees']].map(([key, sign, name]) => (
            <button key={key} type="button" role="radio" aria-checked={current === key} aria-label={name} title={name}
              className={cx(current === key && 'on')} disabled={disabled} onClick={() => onChange({ kind: key })}>{sign}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

const cardValue = (rate) => lineValue({ ...rate, value: rate.listValue });

/** What was agreed with this customer that differs from the catalog card, for the team (never on the quotation). */
export function NegotiatedNote({ item }) {
  const changes = [];
  if (priceNegotiated(item)) changes.push(['Price', inr(item.price), inr(item.listPrice)]);
  for (const rate of item.rates || []) if (rateNegotiated(rate)) changes.push([rate.label, lineValue(rate), cardValue(rate)]);
  if (!changes.length) return null;
  return (
    <div className="negotiated-note">
      <Badge tone="warning">Price changes</Badge>
      <ul>
        {changes.map(([label, now, card]) => <li key={label}><span>{label}</span> <strong>{now}</strong> <s>standard {card}</s></li>)}
      </ul>
    </div>
  );
}

function RateChange({ rate }) {
  const isNumeric = rate.type === 'price' && String(rate.listValue ?? '').trim() !== '' && Number.isFinite(Number(rate.listValue));
  const entered = String(rate.value ?? '').trim();
  const customer = entered === '' ? Number(rate.listValue) : Number(entered);
  if (rate.type === 'price' && (!Number.isFinite(customer) || customer < 0)) return <span className="ql-rate-error">Enter a valid rate, zero or above.</span>;
  if (!rateNegotiated(rate) || entered === '') return <span className="muted">No change</span>;
  if (!isNumeric) return <strong>Changed</strong>;
  const difference = Number((Number(rate.listValue) - customer).toFixed(8));
  const wallet = /wallet|balance/i.test(rate.label);
  if (wallet) return <strong>{rateMoney(Math.abs(difference))} {difference > 0 ? 'less balance' : 'extra balance'}</strong>;
  if (difference <= 0) return <strong>{rateMoney(Math.abs(difference))} higher{rate.unit ? ` / ${rate.unit}` : ''}</strong>;
  const percent = round2(difference / Number(rate.listValue) * 100);
  return <><strong className="ql-rate-off">{percent > 0 ? `${percent}%` : '<0.01%'} off</strong><small>{rateMoney(difference)} less{rate.unit ? ` / ${rate.unit}` : ''}</small></>;
}

// Enter the final customer rate directly. The original rate and calculated saving are read-only,
// so a value like 0.95 always means ₹0.95/message, never a 0.95% discount.
function RatesEditor({ rates, onChange, disabled }) {
  const negotiated = rates.filter(rateNegotiated).length;
  const [open, setOpen] = useState(negotiated > 0);
  const set = (index, value) => onChange(rates.map((rate, position) => (position === index ? { ...rate, value, discount: 0, discountKind: 'percent' } : rate)));
  return (
    <div className={cx('ql-rates', open && 'open')}>
      <button type="button" className="ql-rates-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight size={15} className="ql-rates-caret" aria-hidden="true" />
        <strong>Customer rates</strong>
        <span>Wallet, message &amp; calling rates</span>
        {negotiated > 0 && <Badge tone="warning">{negotiated} changed</Badge>}
      </button>
      {open && (
        <div className="ql-customer-rates">
          <p className="ql-rates-help">{disabled ? 'The rates quoted for this customer.' : 'Enter the final rate for this customer. The discount is calculated automatically.'}</p>
          <div className="ql-rate-columns" aria-hidden="true"><span>Rate</span><span>Standard</span><span>Customer rate (final)</span><span>Discount / change</span></div>
          {rates.map((rate, index) => {
            const changed = rateNegotiated(rate);
            const invalid = rate.type === 'price' && String(rate.value ?? '').trim() !== '' && (!Number.isFinite(Number(rate.value)) || Number(rate.value) < 0);
            return (
              <div key={`${rate.label}-${index}`} className={cx('ql-customer-rate', changed && 'changed', invalid && 'invalid')}>
                <strong className="ql-customer-rate-name">{rate.label}</strong>
                <div className="ql-customer-rate-standard"><span className="ql-rate-mobile-label">Standard</span><span>{cardValue(rate) || '—'}</span></div>
                <label className="ql-customer-rate-input"><span className="ql-rate-mobile-label">Customer rate (final)</span>
                  <span className={cx('ql-rate-box', disabled && 'locked')}>
                    {rate.type === 'price' && <i>₹</i>}
                    <input type={rate.type === 'price' ? 'number' : 'text'} min={rate.type === 'price' ? '0' : undefined} step={rate.type === 'price' ? 'any' : undefined}
                      value={rate.value ?? ''} disabled={disabled} inputMode={rate.type === 'price' ? 'decimal' : 'text'}
                      placeholder={rate.listValue} aria-label={`${rate.label} customer rate`} aria-invalid={invalid || undefined}
                      onChange={(event) => set(index, event.target.value)}
                      onBlur={() => { if (String(rate.value ?? '').trim() === '') set(index, rate.listValue); }} />
                    {rate.unit && <i>/ {rate.unit}</i>}
                  </span>
                </label>
                <div className="ql-customer-rate-change"><RateChange rate={rate} />
                  {changed && !disabled && <button type="button" className="ql-rate-reset" onClick={() => set(index, rate.listValue)} aria-label={`Reset ${rate.label} to standard rate`}><RotateCcw size={12} />Reset</button>}
                </div>
              </div>
            );
          })}
          <p className="ql-rates-footnote">Message and calling rates are charged separately from the plan price above. Changing these rates does not reduce the plan total.</p>
        </div>
      )}
    </div>
  );
}

// A plan sold per message (SMS, RCS, Bulk WhatsApp…): its price is the rate for one message.
const perUnitLine = (item) => item.kind === 'plan' && !item.rates?.length && item.listPrice !== null && item.listPrice !== undefined
  && (Number(item.qty) > 1 || Number(item.listPrice) < 1);

// The same "Customer rates" panel as WhatsApp (WABA) plans, for a per-message plan: enter this
// customer's final rate per message; the saving is worked out, and the line total follows it.
function UnitRateEditor({ item, figures, onChange, disabled }) {
  const unit = item.unit || item.qtyLabel?.replace(/s$/, '') || 'unit';
  const rate = { label: `Price per ${unit}`, type: 'price', value: item.price, listValue: item.listPrice, unit };
  const changed = rateNegotiated(rate);
  const [open, setOpen] = useState(changed);
  const invalid = String(item.price ?? '').trim() !== '' && (!Number.isFinite(Number(item.price)) || Number(item.price) < 0);
  const standardTotal = round2(Number(item.listPrice) * figures.qty);
  const saving = round2(standardTotal - lineGross(figures));
  return (
    <div className={cx('ql-rates', open && 'open')}>
      <button type="button" className="ql-rates-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight size={15} className="ql-rates-caret" aria-hidden="true" />
        <strong>Customer rates</strong>
        <span>Price per {unit} for this customer</span>
        {changed && <Badge tone="warning">1 changed</Badge>}
      </button>
      {open && (
        <div className="ql-customer-rates">
          <p className="ql-rates-help">{disabled ? 'The rate quoted for this customer.' : 'Enter the final rate for this customer. The discount is calculated automatically.'}</p>
          <div className="ql-rate-columns" aria-hidden="true"><span>Rate</span><span>Standard</span><span>Customer rate (final)</span><span>Discount / change</span></div>
          <div className={cx('ql-customer-rate', changed && 'changed', invalid && 'invalid')}>
            <strong className="ql-customer-rate-name">{rate.label}</strong>
            <div className="ql-customer-rate-standard"><span className="ql-rate-mobile-label">Standard</span><span>{rateMoney(item.listPrice)} / {unit}</span></div>
            <label className="ql-customer-rate-input"><span className="ql-rate-mobile-label">Customer rate (final)</span>
              <span className={cx('ql-rate-box', disabled && 'locked')}>
                <i>₹</i>
                <input type="number" min="0" step="any" inputMode="decimal" value={item.price ?? ''} disabled={disabled} placeholder={String(item.listPrice)}
                  aria-label={`${rate.label} customer rate`} aria-invalid={invalid || undefined}
                  onChange={(event) => onChange(event.target.value)}
                  onBlur={() => { if (String(item.price ?? '').trim() === '') onChange(item.listPrice); }} />
                <i>/ {unit}</i>
              </span>
            </label>
            <div className="ql-customer-rate-change"><RateChange rate={rate} />
              {changed && !disabled && <button type="button" className="ql-rate-reset" onClick={() => onChange(item.listPrice)} aria-label="Reset to standard rate"><RotateCcw size={12} />Reset</button>}
            </div>
          </div>
          <p className="ql-rates-footnote">
            This rate sets the line total: {figures.qty.toLocaleString('en-IN')}{item.qtyLabel ? ` ${item.qtyLabel}` : ''} × {rateMoney(figures.price)} = {inr(lineGross(figures))}
            {saving > 0 ? `, ${inr(saving)} less than at the standard rate (${inr(standardTotal)}).` : saving < 0 ? `, ${inr(-saving)} more than at the standard rate.` : '.'}
          </p>
        </div>
      )}
    </div>
  );
}

// "₹5,000 · 10% off" under a discounted line's amount.
function WasPrice({ item }) {
  return <small className="ql-was"><s>{inr(lineGross(item))}</s> · {discountText(item.discountKind, item.discount)} off</small>;
}

// Quote lines with quantity, rate, discount, one-time cost and GST, and an optional extra discount on
// the whole quote. Rates, discounts and GST are locked when the person may not change prices — except
// "price on request" lines, which always need a number. GST starts as the catalog plan has it and can
// be switched on or off for each line. `onDiscountChange` turns on the discount on the whole quote.
export function QuoteEditor({
  items, onChange, gstRate = 18, canEditPrices = true, readOnly = false, onAddProducts, onAddCustom, discount = null, onDiscountChange,
}) {
  const app = useApp();
  const quote = quoteFor(items, gstRate, discount);
  const update = (index, patch) => onChange(items.map((item, position) => (position === index ? { ...item, ...patch } : item)));
  const remove = (index) => onChange(items.filter((_, position) => position !== index));
  const setDiscount = (patch) => onDiscountChange({ ...discount, ...patch });

  if (readOnly) {
    return (
      <div className="quote">
        <div className="quote-table" role="table" aria-label="Quote">
          <div className="qt-row qt-headrow" role="row">
            <span role="columnheader">Item</span><span role="columnheader">Qty</span><span role="columnheader">Rate</span><span role="columnheader">Amount</span>
          </div>
          {numeric(items).map((item, index) => (
            <div className="qt-row" role="row" key={item._id || item.key || index}>
              <span role="cell" className="qt-item">
                <i className="ql-swatch" style={{ background: item.color || 'var(--faint)' }} />
                <span>
                  <strong>{item.productName ? `${item.productName} — ${item.name}` : item.name}</strong>
                  <small>{describe(item)}{item.setupFee > 0 ? ` · ${item.setupLabel || 'One-time'} ${inr(item.setupFee)}` : ''}</small>
                  <NegotiatedNote item={item} />
                </span>
                {item.gst && <Badge>+ GST</Badge>}
              </span>
              <span role="cell" className="num">{Number(item.qty).toLocaleString('en-IN')}{item.qtyLabel ? ` ${item.qtyLabel}` : ''}</span>
              <span role="cell" className="num">{onRequest(item) ? <em className="muted">On request</em> : inr(item.price)}</span>
              <span role="cell" className="num strong qt-amount">
                {onRequest(item) ? '—' : inr(lineAmount(item))}
                {!onRequest(item) && lineDiscount(item) > 0 && <WasPrice item={item} />}
              </span>
            </div>
          ))}
        </div>
        <QuoteTotals quote={quote} discount={discount} />
      </div>
    );
  }

  const discountOn = Boolean(discount) && items.length > 0;
  return (
    <div className="quote">
      <div className="quote-lines">
        {items.map((item, index) => {
          const priceLocked = !canEditPrices && item.kind !== 'custom' && item.listPrice !== null && item.listPrice !== undefined;
          const changedRate = item.listPrice !== null && item.listPrice !== undefined && item.price !== '' && Number(item.price) !== Number(item.listPrice);
          const [figures] = numeric([item]);
          const off = lineDiscount(figures);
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
                <IconButton icon={X} label="Remove line" size="sm" onClick={() => remove(index)} />
              </div>
              <div className="ql-fields">
                <label className="ql-field ql-qty">
                  <span>Qty{item.qtyLabel ? ` (${item.qtyLabel})` : ''}</span>
                  <input type="number" min="0" step="any" inputMode="decimal" value={item.qty} onChange={(event) => update(index, { qty: event.target.value })} />
                  {volumeWords(item.qty) && <small className="ql-qty-words">{volumeWords(item.qty)}</small>}
                </label>
                <label className={cx('ql-field', priceLocked && 'locked')}>
                  <span>{item.kind === 'plan' ? (Number(item.qty) > 1 && item.unit ? `Price per ${item.unit} (₹)` : 'Plan price (₹)') : 'Rate (₹)'}{changedRate && !perUnitLine(item) ? <em> card {inr(item.listPrice)}</em> : ''}</span>
                  <input type="number" min="0" step="any" inputMode="decimal" value={item.price} disabled={priceLocked}
                    placeholder={item.listPrice === null ? 'On request' : ''} onChange={(event) => update(index, { price: event.target.value })}
                    title={priceLocked ? 'Your Business Admin has locked catalog prices' : undefined} />
                </label>
                {(canEditPrices || off > 0) && (
                  <DiscountField label={item.kind === 'plan' ? 'Plan discount' : 'Line discount'} kind={item.discountKind} value={item.discount === 0 ? '' : item.discount} disabled={!canEditPrices}
                    title={canEditPrices ? undefined : 'Your Business Admin has locked prices and discounts'}
                    onChange={(patch) => update(index, { ...('value' in patch ? { discount: patch.value } : {}), ...('kind' in patch ? { discountKind: patch.kind } : {}) })} />
                )}
                {(Number(item.setupFee) > 0 || item.setupLabel) && (
                  <label className={cx('ql-field', !canEditPrices && 'locked')}>
                    <span>{item.setupLabel || 'One-time'} (₹)</span>
                    <input type="number" min="0" step="any" inputMode="decimal" value={item.setupFee} disabled={!canEditPrices} onChange={(event) => update(index, { setupFee: event.target.value })} />
                  </label>
                )}
                <div className="ql-field ql-gst">
                  <span>GST</span>
                  <button type="button" role="switch" aria-checked={Boolean(item.gst)} className={cx('ql-gst-toggle', item.gst && 'on')}
                    disabled={!canEditPrices} onClick={() => update(index, { gst: !item.gst })}
                    title={canEditPrices ? (item.gst ? `GST ${gstRate}% is added to this line` : 'No GST on this line') : 'Your Business Admin has locked prices and GST'}>
                    <i className="ql-gst-knob" aria-hidden="true" />{item.gst ? `+ ${gstRate}%` : 'No GST'}
                  </button>
                </div>
                <div className="ql-amount">
                  <span>Amount</span>
                  <strong>{onRequest(item) ? <em className="muted">On request</em> : inr(lineAmount(figures))}</strong>
                  {!onRequest(item) && figures.qty > 1 && <small className="ql-amount-calc">{figures.qty.toLocaleString('en-IN')} × {rateMoney(figures.price)}</small>}
                  {!onRequest(item) && off > 0 && <WasPrice item={figures} />}
                  {item.gst && lineGst(figures, gstRate) > 0 && <small>+ {inr(lineGst(figures, gstRate))} GST</small>}
                </div>
              </div>
              {item.rates?.length > 0 && <RatesEditor rates={item.rates} disabled={!canEditPrices} onChange={(rates) => update(index, { rates })} />}
              {perUnitLine(item) && <UnitRateEditor item={item} figures={figures} disabled={priceLocked} onChange={(price) => update(index, { price })} />}
            </div>
          );
        })}
        {!items.length && <p className="quote-empty">No items yet.</p>}
        {discountOn && canEditPrices && onDiscountChange && (
          <div className="quote-line ql-discount-line">
            <div className="ql-main">
              <span className="ql-disc-icon" aria-hidden="true"><Tag size={15} /></span>
              <div className="ql-name">
                <strong>Discount on the total</strong>
                <small>Taken off all the lines and one-time charges, before GST</small>
              </div>
              <IconButton icon={X} label="Remove the discount on the total" size="sm" onClick={() => onDiscountChange(null)} />
            </div>
            <div className="ql-fields">
              <label className="ql-field ql-disc-name">
                <span>Name on the quotation</span>
                <input value={discount.label || ''} maxLength={60} placeholder="Discount" onChange={(event) => setDiscount({ label: event.target.value })} />
              </label>
              <DiscountField kind={discount.kind} value={discount.value} onChange={setDiscount} />
              <div className="ql-amount">
                <span>Amount</span>
                <strong className="ql-less">− {inr(quote.extraDiscount)}</strong>
              </div>
            </div>
          </div>
        )}
      </div>
      {(onAddProducts || onAddCustom || onDiscountChange) && (
        <div className="quote-add">
          {onAddProducts && <Button variant="secondary" size="sm" icon={Plus} onClick={onAddProducts}>Add from catalog</Button>}
          {onAddCustom && canEditPrices && <Button variant="ghost" size="sm" icon={Plus} onClick={onAddCustom}>Add custom line</Button>}
          {onDiscountChange && canEditPrices && items.length > 0 && !discount && (
            <Button variant="ghost" size="sm" icon={Tag} onClick={() => onDiscountChange({ kind: 'percent', value: '', label: '' })}>Add discount on total</Button>
          )}
        </div>
      )}
      {hasDiscount(items, discount) && <Notice tone="warning" title={app?.permissions?.isOwner ? 'Business Admin authorisation' : 'Price approval required'}>
        {app?.permissions?.isOwner ? 'Saving authorises these customer prices and discounts.'
          : app?.user?.role === 'operational_manager' ? 'The Business Admin must approve these prices before you can create a quotation.'
            : 'Your Operational Manager or Business Admin must approve these prices before you can create a quotation.'}
      </Notice>}
      <QuoteTotals quote={quote} discount={discount} />
    </div>
  );
}

export const customLine = () => ({ key: `custom:${Date.now()}`, kind: 'custom', name: '', unit: '', listPrice: null, price: '', qty: 1, discount: '', discountKind: 'percent', gst: true, setupFee: 0, setupLabel: '', details: [] });

const lineDiscountPayload = (item) => ({
  discount: Number(item.discount) || 0,
  discountKind: item.discountKind === 'amount' ? 'amount' : 'percent',
  // A plan's rates as agreed with this customer, by position (the server keeps labels and card values).
  ...(item.rates?.length ? { rates: item.rates.map((rate) => ({ value: rate.value, discount: Number(rate.discount) || 0, discountKind: rate.discountKind || 'percent' })) } : {}),
});

// What the API expects for each line.
export const itemsPayload = (items) => items.map((item) => (item._id
  ? {
    _id: item._id, qty: item.qty, price: item.price === '' ? null : item.price, ...lineDiscountPayload(item), setupFee: item.setupFee, note: item.note, gst: Boolean(item.gst),
    ...(item.kind === 'custom' ? { name: item.name, unit: item.unit } : {}),
  }
  : item.kind === 'custom'
    ? { kind: 'custom', name: item.name, unit: item.unit, price: item.price === '' ? 0 : item.price, qty: item.qty, ...lineDiscountPayload(item), gst: Boolean(item.gst), setupFee: item.setupFee }
    : { kind: item.kind, product: item.product, planRef: item.planRef, qty: item.qty, price: item.price === '' ? null : item.price, ...lineDiscountPayload(item), setupFee: item.setupFee, gst: Boolean(item.gst) }));

// The discount on the whole quote for the API (null for none), and a lead's saved one as a draft to edit.
export const discountPayload = (discount) => (discount && Number(discount.value) > 0
  ? { kind: discount.kind === 'amount' ? 'amount' : 'percent', value: Number(discount.value), label: String(discount.label || '').trim() }
  : null);

export const discountDraft = (discount) => (discount && Number(discount.value) > 0 ? { kind: discount.kind, value: discount.value, label: discount.label || '' } : null);
