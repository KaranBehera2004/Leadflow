import { useEffect, useState } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../lib/context';
import { customerName, dateLong, districtOf, inr, leadNo, personName, rupeesInWords } from '../lib/format';
import { lineAmount } from '../lib/quote';
import { Button, Notice, Spinner } from '../components/ui';

const join = (...parts) => parts.filter((part) => String(part || '').trim()).join(', ');

function addressLines(address = {}) {
  return [join(address.line1, address.line2), join(address.city, districtOf(address)), join(address.state, address.pincode)].filter(Boolean);
}

export default function Quotation({ id }) {
  const { business, user } = useApp();
  const [lead, setLead] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.leads.get(id).then((result) => setLead(result.lead)).catch((err) => setError(err.message));
  }, [id]);

  useEffect(() => {
    if (lead) document.title = `Quotation Q-${leadNo(lead.number)} · ${customerName(lead.customer)}`;
  }, [lead]);

  if (error) return <div className="quote-doc-wrap"><Notice tone="danger" title="The quotation could not be made">{error}</Notice></div>;
  if (!lead) return <div className="quote-doc-wrap"><Spinner label="Preparing the quotation…" /></div>;

  const settings = business.catalogSettings || {};
  const today = new Date();
  const validTill = new Date(today.getTime() + (settings.quoteValidityDays || 15) * 86400000);
  const quote = lead.quote || {};
  const customer = lead.customer || {};
  const preparedBy = lead.assignedTo || user;
  let row = 0;

  return (
    <div className="quote-doc-wrap">
      <div className="quote-toolbar no-print">
        <a className="btn btn-ghost btn-md" href={`#/leads/${lead._id}`}><ArrowLeft size={16} /><span>Back to the lead</span></a>
        <span className="muted small">Use “Save as PDF” in the print window to send it as a PDF.</span>
        <Button icon={Printer} onClick={() => window.print()}>Print / Save as PDF</Button>
      </div>

      <article className="quote-doc">
        <header className="qd-head">
          <div className="qd-from">
            <h1>{business.name}</h1>
            {business.legalName && business.legalName !== business.name && <p className="qd-legal">{business.legalName}</p>}
            {addressLines(business.address).map((line) => <p key={line}>{line}</p>)}
            <p>{[business.phone, business.primaryEmail, business.website].filter(Boolean).join(' · ')}</p>
            {business.gstin && <p><strong>GSTIN</strong> {business.gstin}</p>}
          </div>
          <div className="qd-title">
            <h2>Quotation</h2>
            <dl>
              <div><dt>Quotation no.</dt><dd>Q-{leadNo(lead.number)}</dd></div>
              <div><dt>Date</dt><dd>{dateLong(today)}</dd></div>
              <div><dt>Valid till</dt><dd>{dateLong(validTill)}</dd></div>
              <div><dt>Prepared by</dt><dd>{personName(preparedBy)}</dd></div>
            </dl>
          </div>
        </header>

        <section className="qd-parties">
          <div>
            <h3>Quotation for</h3>
            <p className="qd-strong">{customer.legalName || customerName(customer)}</p>
            {customer.tradeName && customer.tradeName !== customer.legalName && <p>Trade name: {customer.tradeName}</p>}
            <p>Kind attention: {customer.contactName}{customer.designation ? `, ${customer.designation}` : ''}</p>
            {addressLines(customer.address).map((line) => <p key={line}>{line}</p>)}
            <p>{[customer.phone, customer.email].filter(Boolean).join(' · ')}</p>
            {customer.gstin && <p><strong>GSTIN</strong> {customer.gstin}</p>}
          </div>
          <div>
            <h3>Subject</h3>
            <p className="qd-strong">{lead.title}</p>
            {lead.requirement && <p className="prewrap qd-req">{lead.requirement}</p>}
          </div>
        </section>

        {lead.items.length ? (
          <table className="qd-table">
            <thead>
              <tr><th className="qd-no">#</th><th>Description</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Amount</th></tr>
            </thead>
            <tbody>
              {lead.items.map((item) => {
                row += 1;
                const onRequest = item.listPrice === null && !Number(item.price);
                return [
                  <tr key={item._id} className="qd-item">
                    <td className="qd-no">{row}</td>
                    <td>
                      <strong>{item.productName ? `${item.productName} — ${item.name}` : item.name}</strong>
                      <span className="qd-caption">{[item.kind === 'addon' ? 'Add-on' : item.caption, item.unit && `per ${item.unit}`, item.gst && `+ GST ${quote.gstRate ?? settings.gstRate ?? 18}%`].filter(Boolean).join(' · ')}</span>
                      {item.details?.length > 0 && <ul className="qd-details">{item.details.map((detail) => <li key={detail}>{detail}</li>)}</ul>}
                    </td>
                    <td className="num">{Number(item.qty).toLocaleString('en-IN')}{item.qtyLabel ? ` ${Number(item.qty) === 1 ? item.qtyLabel.replace(/s$/, '') : item.qtyLabel}` : ''}</td>
                    <td className="num">{onRequest ? 'On request' : inr(item.price)}</td>
                    <td className="num">{onRequest ? '—' : inr(lineAmount(item))}</td>
                  </tr>,
                  item.setupFee > 0 && (
                    <tr key={`${item._id}-setup`} className="qd-setup">
                      <td className="qd-no" />
                      <td>{item.setupLabel || 'One-time cost'} — {item.productName || item.name}</td>
                      <td className="num">1</td>
                      <td className="num">{inr(item.setupFee)}</td>
                      <td className="num">{inr(item.setupFee)}</td>
                    </tr>
                  ),
                ];
              })}
            </tbody>
          </table>
        ) : (
          <p className="qd-empty">Estimated value: {inr(lead.value)} (before GST).</p>
        )}

        {lead.items.length > 0 && (
          <div className="qd-sum">
            <p className="qd-words"><span>Amount in words</span>{rupeesInWords(quote.total)}</p>
            <dl className="qd-totals">
              <div><dt>Subtotal</dt><dd>{inr(quote.subtotal)}</dd></div>
              {quote.oneTime > 0 && <div><dt>One-time charges</dt><dd>{inr(quote.oneTime)}</dd></div>}
              {quote.tax > 0 && <div><dt>GST @ {quote.gstRate}% on {inr(quote.taxable)}</dt><dd>{inr(quote.tax)}</dd></div>}
              <div className="qd-grand"><dt>Total</dt><dd>{inr(quote.total)}</dd></div>
            </dl>
          </div>
        )}

        <section className="qd-notes">
          {settings.quoteTerms && (
            <div><h3>Terms &amp; conditions</h3><p className="prewrap">{settings.quoteTerms}</p></div>
          )}
          {settings.bankDetails && (
            <div><h3>Bank details</h3><p className="prewrap">{settings.bankDetails}</p></div>
          )}
        </section>

        <footer className="qd-foot">
          <p>We look forward to working with you.</p>
          <div className="qd-sign">
            <span>For {business.legalName || business.name}</span>
            <span className="qd-sign-line">Authorised signatory</span>
          </div>
        </footer>
        <p className="qd-generated">Computer-generated quotation · {business.name} · Q-{leadNo(lead.number)}</p>
      </article>
    </div>
  );
}
