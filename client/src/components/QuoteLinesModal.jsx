import { useState } from 'react';
import { api } from '../lib/api';
import { useApp, useToast } from '../lib/context';
import { inr } from '../lib/format';
import { CatalogBrowser } from './Catalog';
import { QuoteEditor, customLine, discountDraft, discountPayload, itemsPayload, quoteFor } from './QuoteEditor';
import { Button, Modal, Notice, Spinner } from './ui';

// The quote lines of a lead, edited in a window (the quotation studio's "Edit lines"): plans and
// add-ons from the catalog, or the business's own lines. Saving them changes the lead's quote;
// a quotation already sent or approved then goes back to draft (the server does that).

const toDraft = (items) => items.map((item) => ({
  ...item,
  key: item.kind === 'custom' ? `custom:${item._id}` : `${item.kind}:${item.product}:${item.planRef}`,
  product: item.product ? String(item.product) : item.product,
  price: item.price ?? '',
  listPrice: item.listPrice ?? null,
}));

export default function QuoteLinesModal({ lead, onClose, onSaved }) {
  const { business, permissions } = useApp();
  const toast = useToast();
  const [draft, setDraft] = useState(() => toDraft(lead.items || []));
  const [discount, setDiscount] = useState(() => discountDraft(lead.discount));
  const [catalog, setCatalog] = useState(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const gstRate = lead.quote?.gstRate ?? business.catalogSettings?.gstRate ?? 18;
  const canQuote = business.features.catalog || permissions.role === 'super_admin';
  const locked = ['pending', 'approved'].includes(lead.quotation?.status);

  const openCatalog = async () => {
    setPicking(true);
    if (!catalog) {
      try { setCatalog((await api.catalog.get()).products); } catch { setCatalog([]); }
    }
  };

  const save = async () => {
    if (draft.some((item) => item.kind === 'custom' && !String(item.name).trim())) {
      toast('Give every custom line a name.', 'error');
      return;
    }
    setBusy(true);
    try {
      const result = await api.leads.update(lead._id, { items: itemsPayload(draft), ...(permissions.canEditPrices ? { discount: draft.length ? discountPayload(discount) : null } : {}) });
      toast(locked ? 'Lines saved. The quotation is back in draft.' : 'Lines saved');
      onSaved(result.lead);
      onClose();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Quote lines" subtitle="Plans and add-ons from the catalog, or your own lines. The quotation shows them in this order." size="xl" onClose={onClose} closeOnBackdrop={false}
      footer={(
        <>
          <span className="muted modal-foot-note">New total {inr(quoteFor(draft, gstRate, discount).total)}</span>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={busy}>Save lines</Button>
        </>
      )}>
      {locked && (
        <Notice tone="warning" title="This sends the quotation back to draft">
          {lead.quotation.status === 'approved'
            ? 'Changing the lines of an approved quotation starts its next revision, which needs approval again. The approved one stays downloadable.'
            : 'It is waiting for approval. Changing the lines takes it back to draft, to be sent again.'}
        </Notice>
      )}
      <QuoteEditor items={draft} onChange={setDraft} gstRate={gstRate} canEditPrices={permissions.canEditPrices}
        discount={discount} onDiscountChange={setDiscount}
        onAddProducts={canQuote ? openCatalog : undefined} onAddCustom={() => setDraft([...draft, customLine()])} />
      {picking && (
        <Modal title="Add from the catalog" subtitle="Open a product card and add plans or add-ons." size="xl" onClose={() => setPicking(false)}
          footer={<Button onClick={() => setPicking(false)}>Done · {draft.length} line{draft.length === 1 ? '' : 's'}</Button>}>
          {catalog ? <CatalogBrowser products={catalog} items={draft} onChange={setDraft} /> : <Spinner />}
        </Modal>
      )}
    </Modal>
  );
}
