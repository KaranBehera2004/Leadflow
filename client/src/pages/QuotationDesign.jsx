import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ImageUp, RotateCcw, Save, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useConfirm, useToast } from '../lib/context';
import { INTRO_PLACEHOLDERS } from '../lib/quotation';
import PdfPreview from '../components/PdfPreview';
import { Button, Card, Field, Input, PageHeader, Segmented, TextArea, Toggle, cx } from '../components/ui';

// Quotation design (#/quotation-design, Business Admin): how every quotation PDF looks — layout,
// colour, logo, what the header, table and totals show, the closing, signature and footer — and
// who has to approve quotations. The preview beside it is the real PDF, with the newest quoted
// lead (or a sample). Images save as soon as they're chosen; everything else with Save.

// The layouts (server lib/quotationPdf.js STYLES): each its own top, table head and total.
const TEMPLATES = [
  { value: 'modern', label: 'Modern', text: 'A colour band, filled table head and total' },
  { value: 'classic', label: 'Classic', text: 'Ruled table with a grey head, formal' },
  { value: 'minimal', label: 'Minimal', text: 'Hairlines only, colour on the total' },
  { value: 'banner', label: 'Banner', text: 'Your colour across the top, logo on a white tile' },
  { value: 'corporate', label: 'Corporate', text: 'Dark header with a colour edge, dark table head' },
  { value: 'elegant', label: 'Elegant', text: 'Centred, the title between fine rules' },
  { value: 'stripe', label: 'Side stripe', text: 'A colour stripe down the left of every page' },
  { value: 'boxed', label: 'Boxed', text: 'Details in tinted boxes, outlined total' },
  { value: 'letterhead', label: 'Letterhead', text: 'Logo and address on top, a bold rule, large title' },
  { value: 'soft', label: 'Soft', text: 'A pale header panel and rounded shapes' },
];
// Flat brand colours to choose from (any other can be typed in).
const ACCENTS = ['#c2410c', '#ea580c', '#b91c1c', '#be123c', '#a16207', '#15803d', '#0f766e', '#0369a1', '#1d4ed8', '#0f172a', '#475569'];
const APPROVAL = [
  { value: 'agents', label: 'Agents’ quotations', text: 'Agents send theirs to the Business Admin. Admins and the Business Admin finalise their own.' },
  { value: 'all', label: 'Agents’ and Admins’', text: 'Everyone except the Business Admin needs approval.' },
  { value: 'none', label: 'Nobody’s', text: 'Whoever prepares a quotation finalises it. No approval step.' },
];
const ASSETS = {
  logo: { label: 'Logo', hint: 'At the top left. A wide PNG with a transparent background looks best.' },
  signature: { label: 'Signature', hint: 'Above the signatory’s name. A PNG with a transparent background.' },
  stamp: { label: 'Company stamp', hint: 'Beside the signature.' },
};
const HEX = /^#[0-9a-f]{6}$/i;

const designOf = (business) => {
  const { assets: _assets, ...design } = business.quotationSettings || {};
  return { ...design, columns: { ...(design.columns || {}) } };
};
const catalogOf = (business) => {
  const settings = business.catalogSettings || {};
  return { quoteValidityDays: settings.quoteValidityDays ?? 15, quoteTerms: settings.quoteTerms || '', bankDetails: settings.bankDetails || '' };
};

/** One of the business's images: shown, replaced or removed straight away. */
function AssetPicker({ kind, version, onChanged }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [url, setUrl] = useState(null);
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const info = ASSETS[kind];

  useEffect(() => {
    let cancelled = false;
    let made = null;
    if (!version) { setUrl(null); return undefined; }
    api.quotations.asset(kind).then((next) => {
      made = next;
      if (!cancelled) setUrl(next);
    }).catch(() => {});
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [kind, version]);

  const upload = async (file) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) { toast('Use a PNG or JPEG image.', 'error'); return; }
    if (file.size > 1024 * 1024) { toast('That image is over 1 MB. Choose a smaller one.', 'error'); return; }
    setBusy(true);
    try {
      await api.quotations.uploadAsset(kind, file);
      await onChanged();
      toast(`${info.label} saved`);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!(await confirm({ title: `Remove the ${info.label.toLowerCase()}?`, message: 'Quotations stop showing it.', confirmLabel: 'Remove', danger: true }))) return;
    setBusy(true);
    try {
      await api.quotations.removeAsset(kind);
      await onChanged();
      toast(`${info.label} removed`);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="asset-picker">
      <div className={cx('asset-thumb', kind, !url && 'empty')}>
        {url ? <img src={url} alt={info.label} /> : <ImageUp size={20} />}
      </div>
      <div className="asset-text">
        <strong>{info.label}</strong>
        <small>{info.hint} PNG or JPEG, up to 1 MB.</small>
        <div className="row-gap">
          <input ref={input} type="file" accept="image/png,image/jpeg" hidden onChange={(event) => { upload(event.target.files?.[0]); event.target.value = ''; }} />
          <Button size="sm" variant="secondary" icon={ImageUp} loading={busy} onClick={() => input.current?.click()}>{version ? 'Replace' : 'Upload'}</Button>
          {version > 0 && <Button size="sm" variant="ghost" icon={Trash2} disabled={busy} onClick={remove}>Remove</Button>}
        </div>
      </div>
    </div>
  );
}

/** A small drawing of each layout, for its card. */
function TemplateSketch({ value, accent }) {
  return (
    <span className={cx('tpl-sketch', `tpl-${value}`)} style={{ '--tpl': accent }} aria-hidden="true">
      <i className="tpl-band" />
      <i className="tpl-head"><b /><b /></i>
      <i className="tpl-strip" />
      <i className="tpl-table"><b /><b /><b /></i>
      <i className="tpl-total" />
    </span>
  );
}

export default function QuotationDesign() {
  const { business, refreshWorkspace } = useApp();
  const toast = useToast();
  const [design, setDesign] = useState(() => designOf(business));
  const [catalog, setCatalog] = useState(() => catalogOf(business));
  const [saving, setSaving] = useState(false);
  const saved = useMemo(() => JSON.stringify([designOf(business), catalogOf(business)]), [business]);
  const dirty = JSON.stringify([design, catalog]) !== saved;
  const assets = business.quotationSettings?.assets || {};
  const set = (patch) => setDesign((current) => ({ ...current, ...patch }));
  const setColumn = (key, value) => setDesign((current) => ({ ...current, columns: { ...current.columns, [key]: value } }));
  const setCatalogField = (patch) => setCatalog((current) => ({ ...current, ...patch }));
  const stageName = (key) => business.pipelineStages.find((stage) => stage.key === key)?.name;
  const followStages = ['quotation', 'approval_pending', 'approval_received'].map(stageName);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = async () => {
    if (!HEX.test(design.accent || '')) { toast('Choose a colour like #c2410c.', 'error'); return; }
    setSaving(true);
    try {
      await api.settings.update({ quotationSettings: design, catalogSettings: { ...catalog, quoteValidityDays: Number(catalog.quoteValidityDays) || 15 } });
      await refreshWorkspace();
      toast('Quotation design saved. Every quotation uses it now.');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };
  const discard = () => {
    setDesign(designOf(business));
    setCatalog(catalogOf(business));
  };

  const accent = HEX.test(design.accent || '') ? design.accent : '#c2410c';
  const example = `${design.numberPrefix ?? 'QT-'}0007`;

  return (
    <div className="qd-page">
      <PageHeader title="Quotation design" subtitle="How every quotation PDF looks, and who approves quotations. The preview is the real PDF; save to use the changes."
        actions={(
          <>
            <Button variant="ghost" icon={RotateCcw} disabled={!dirty || saving} onClick={discard}>Discard</Button>
            <Button icon={Save} loading={saving} disabled={!dirty} onClick={save}>Save design</Button>
          </>
        )} />

      <div className="qd-layout">
        <div className="qd-form">
          <Card title="Layout and colour">
            <div className="tpl-cards" role="radiogroup" aria-label="Layout">
              {TEMPLATES.map((template) => (
                <button key={template.value} type="button" role="radio" aria-checked={design.template === template.value}
                  className={cx('tpl-card', design.template === template.value && 'active')} onClick={() => set({ template: template.value })}>
                  <TemplateSketch value={template.value} accent={accent} />
                  <strong>{template.label}</strong>
                  <small>{template.text}</small>
                  {design.template === template.value && <span className="tpl-check"><Check size={12} strokeWidth={3} /></span>}
                </button>
              ))}
            </div>
            <Field label="Colour" hint="Titles, the table head and the total. Flat, like your brand.">
              <div className="swatches">
                {ACCENTS.map((color) => (
                  <button key={color} type="button" className={cx('swatch', design.accent === color && 'active')} style={{ '--swatch': color }}
                    aria-label={`Colour ${color}`} aria-pressed={design.accent === color} onClick={() => set({ accent: color })}>
                    {design.accent === color && <Check size={13} strokeWidth={3} />}
                  </button>
                ))}
                <label className="swatch-custom">
                  <input type="color" value={accent} onChange={(event) => set({ accent: event.target.value })} aria-label="Pick any colour" />
                  <input className="input mono" value={design.accent || ''} maxLength={7} onChange={(event) => set({ accent: event.target.value.trim() })} aria-label="Colour code" />
                </label>
              </div>
            </Field>
            <div className="form-grid two">
              <Field label="Paper"><Segmented options={[{ value: 'A4', label: 'A4' }, { value: 'LETTER', label: 'US Letter' }]} value={design.paper} onChange={(paper) => set({ paper })} /></Field>
              <Field label="Text size"><Segmented options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} value={design.density} onChange={(density) => set({ density })} /></Field>
            </div>
          </Card>

          <Card title="Logo and header" subtitle="Your business details come from Settings → Business profile.">
            <AssetPicker kind="logo" version={assets.logo} onChanged={refreshWorkspace} />
            <Field label="Logo size"><Segmented options={[{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }]} value={design.logoSize} onChange={(logoSize) => set({ logoSize })} /></Field>
            <div className="toggle-stack">
              <Toggle checked={design.showBusinessName} onChange={(showBusinessName) => set({ showBusinessName })} label="Business name" description="Turn off when the logo already says it (it always shows without a logo)." />
              <Toggle checked={design.showAddress} onChange={(showAddress) => set({ showAddress })} label="Address" />
              <Toggle checked={design.showContact} onChange={(showContact) => set({ showContact })} label="Phone, email and website" />
              <Toggle checked={design.showGstin} onChange={(showGstin) => set({ showGstin })} label="GSTIN" />
            </div>
          </Card>

          <Card title="Title and number">
            <div className="form-grid two">
              <Input label="Title" value={design.title || ''} maxLength={40} onChange={(event) => set({ title: event.target.value })} hint="e.g. Quotation, Proforma invoice, Estimate" />
              <Input label="Number starts with" value={design.numberPrefix ?? ''} maxLength={12} onChange={(event) => set({ numberPrefix: event.target.value })} hint={`Numbers look like ${example}; a revision adds -R1.`} />
              <Input label="Valid for" type="number" min="1" max="365" suffix="days" value={catalog.quoteValidityDays} onChange={(event) => setCatalogField({ quoteValidityDays: event.target.value })} hint="From the day it’s approved. Each quotation can change it." />
            </div>
          </Card>

          <Card title="Customer and introduction">
            <div className="form-grid two">
              <Input label="Heading over the customer" value={design.customerHeading || ''} maxLength={40} onChange={(event) => set({ customerHeading: event.target.value })} placeholder="Quotation for" />
            </div>
            <div className="toggle-stack">
              <Toggle checked={design.showAttention} onChange={(showAttention) => set({ showAttention })} label="“Kind attention” with the contact person" />
              <Toggle checked={design.showCustomerGstin} onChange={(showCustomerGstin) => set({ showCustomerGstin })} label="Customer’s GSTIN" />
              <Toggle checked={design.showSubject} onChange={(showSubject) => set({ showSubject })} label="Subject" description="The lead’s title, or what the quotation’s subject says." />
            </div>
            <TextArea label="Standard introduction" rows={5} value={design.intro || ''} maxLength={2000} onChange={(event) => set({ intro: event.target.value })}
              hint={`Above the lines. These fill themselves in: ${INTRO_PLACEHOLDERS.join(' ')}. Leave it empty for none; each quotation can write its own.`} />
          </Card>

          <Card title="Lines table">
            <div className="toggle-grid">
              <Toggle compact checked={design.columns.qty} onChange={(value) => setColumn('qty', value)} label="Qty" />
              <Toggle compact checked={design.columns.rate} onChange={(value) => setColumn('rate', value)} label="Rate" />
              <Toggle compact checked={design.columns.tax} onChange={(value) => setColumn('tax', value)} label="GST %" />
              <Toggle compact checked={design.columns.amount} onChange={(value) => setColumn('amount', value)} label="Amount" />
              <Toggle compact checked={design.columns.hsn} onChange={(value) => setColumn('hsn', value)} label="HSN / SAC" />
            </div>
            {design.columns.hsn && <Input label="HSN / SAC code" value={design.hsnCode || ''} maxLength={20} onChange={(event) => set({ hsnCode: event.target.value })} placeholder="e.g. 998315" hint="Shown on every line." />}
            <Toggle checked={design.showItemDetails} onChange={(showItemDetails) => set({ showItemDetails })} label="What each plan includes" description="The plan’s lines from the catalog, as bullets under it." />
          </Card>

          <Card title="Totals">
            <div className="toggle-stack">
              <Toggle checked={design.splitGst} onChange={(splitGst) => set({ splitGst })} label="CGST + SGST inside your state"
                description="When the customer is in your state the GST shows as CGST and SGST halves; otherwise as IGST." />
              <Toggle checked={design.showAmountInWords} onChange={(showAmountInWords) => set({ showAmountInWords })} label="Amount in words" description="e.g. One lakh three hundred rupees only." />
            </div>
          </Card>

          <Card title="Terms, bank and closing">
            <Toggle checked={design.showTerms} onChange={(showTerms) => set({ showTerms })} label="Terms & conditions" />
            {design.showTerms && (
              <TextArea rows={5} value={catalog.quoteTerms} maxLength={4000} onChange={(event) => setCatalogField({ quoteTerms: event.target.value })} aria-label="Standard terms and conditions"
                placeholder={'1. Prices are exclusive of GST unless stated.\n2. 100% advance with the order.\n3. Wallet balance is non-refundable.'} hint="The standard terms. Each quotation can use its own." />
            )}
            <Toggle checked={design.showBank} onChange={(showBank) => set({ showBank })} label="Bank details" description="Beside the totals." />
            {design.showBank && (
              <TextArea rows={4} value={catalog.bankDetails} maxLength={2000} onChange={(event) => setCatalogField({ bankDetails: event.target.value })} aria-label="Bank details"
                placeholder={'Account name\nBank, branch\nA/c no. · IFSC'} />
            )}
            <Input label="Closing line" value={design.closing || ''} maxLength={300} onChange={(event) => set({ closing: event.target.value })} placeholder="We look forward to working with you." />
          </Card>

          <Card title="Signature">
            <Toggle checked={design.showSignature} onChange={(showSignature) => set({ showSignature })} label="Signature block" description="“For your business”, the signature and stamp, and the signatory." />
            {design.showSignature && (
              <>
                <div className="form-grid two">
                  <Input label="Signatory’s name" value={design.signatoryName || ''} maxLength={80} onChange={(event) => set({ signatoryName: event.target.value })} placeholder="e.g. Karan Behera" />
                  <Input label="Their title" value={design.signatoryTitle || ''} maxLength={80} onChange={(event) => set({ signatoryTitle: event.target.value })} placeholder="Authorised signatory" />
                </div>
                <AssetPicker kind="signature" version={assets.signature} onChanged={refreshWorkspace} />
                <AssetPicker kind="stamp" version={assets.stamp} onChanged={refreshWorkspace} />
              </>
            )}
          </Card>

          <Card title="Footer">
            <Input label="Footer note" value={design.footerNote || ''} maxLength={200} onChange={(event) => set({ footerNote: event.target.value })} placeholder="This is a computer-generated quotation." />
            <Toggle checked={design.showPageNumbers} onChange={(showPageNumbers) => set({ showPageNumbers })} label="Page numbers" description="“QT-0007 · Page 1 of 2” on every page." />
          </Card>

          <Card title="Approval" subtitle="Whose quotations wait for the Business Admin before they can be downloaded.">
            <div className="choice-cards" role="radiogroup" aria-label="Who needs approval">
              {APPROVAL.map((option) => (
                <button key={option.value} type="button" role="radio" aria-checked={design.approval === option.value}
                  className={cx('choice-card', design.approval === option.value && 'active')} onClick={() => set({ approval: option.value })}>
                  <span className="choice-dot" />
                  <span><strong>{option.label}</strong><small>{option.text}</small></span>
                </button>
              ))}
            </div>
            <Toggle checked={design.moveStages} onChange={(moveStages) => set({ moveStages })} label="Move the lead along with its quotation"
              description={followStages.every(Boolean)
                ? `Starting a quotation moves the lead to “${followStages[0]}”, sending it to “${followStages[1]}”, and approval to “${followStages[2]}”.`
                : 'Moves the lead to your Quotation, Approval pending and Approval received stages, where you have them.'} />
          </Card>
          {dirty && (
            <div className="qd-savebar">
              <span>You have unsaved changes.</span>
              <Button variant="ghost" size="sm" onClick={discard}>Discard</Button>
              <Button size="sm" icon={Save} loading={saving} onClick={save}>Save design</Button>
            </div>
          )}
        </div>

        <div className="qd-preview">
          <PdfPreview title="Preview" version={JSON.stringify([design, catalog, assets])} load={() => api.quotations.designPreview(design, catalog)}
            note="Your newest quoted lead (or a sample), marked SAMPLE. Real quotations don’t have the mark once approved." />
        </div>
      </div>
    </div>
  );
}
