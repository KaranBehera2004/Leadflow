import { isOwner, teamIds } from './access.js';
import { forbidden } from './http.js';
import { hasDiscount } from './quote.js';

// Compare the exact commercial terms, independently of generated line IDs or activity timestamps.
export const pricingSnapshot = (lead) => JSON.stringify({
  items: (lead.items || []).map((item) => ({
    kind: item.kind, product: String(item.product?._id || item.product || ''), planRef: item.planRef,
    name: item.name, price: Number(item.price), listPrice: item.listPrice, qty: Number(item.qty),
    discount: Number(item.discount) || 0, discountKind: item.discountKind || 'percent',
    setupFee: Number(item.setupFee) || 0, gst: Boolean(item.gst),
    rates: (item.rates || []).map((rate) => ({ label: rate.label, value: rate.value, listValue: rate.listValue, unit: rate.unit, type: rate.type,
      discount: Number(rate.discount) || 0, discountKind: rate.discountKind || 'percent' })),
  })),
  discount: Number(lead.discount?.value) > 0 ? { kind: lead.discount.kind, value: Number(lead.discount.value), label: lead.discount.label || '' } : null,
});

export const discountIsBlocked = (lead) => hasDiscount(lead.items, lead.discount)
  && !(lead.discountApproval?.status === 'approved' && lead.discountApproval.snapshot === pricingSnapshot(lead));

export function assertDiscountApproved(lead) {
  if (discountIsBlocked(lead)) throw forbidden('The discount must be approved by the Operational Manager or Business Admin before this lead can proceed to quotation.', { code: 'DISCOUNT_APPROVAL_REQUIRED' });
}

export function requestDiscountApproval(req, lead, { force = false } = {}) {
  const snapshot = pricingSnapshot(lead);
  if (!hasDiscount(lead.items, lead.discount)) {
    lead.discountApproval = { status: 'not_required', snapshot };
    return;
  }
  if (!force && lead.discountApproval?.snapshot === snapshot && ['pending', 'approved', 'rejected'].includes(lead.discountApproval.status)) return;
  const owner = isOwner(req.user);
  lead.discountApproval = {
    status: owner ? 'approved' : 'pending', snapshot,
    requestedBy: req.user._id, requestedAt: new Date(),
    reviewedBy: owner ? req.user._id : null, reviewedAt: owner ? new Date() : null,
    reviewNote: owner ? 'Authorised by Business Admin' : '',
  };
  lead.activities.push({ type: 'quote', actor: req.user._id,
    text: owner ? 'Discount authorised by Business Admin' : 'Discount submitted for approval. Quotation is blocked until approval.' });
  if (!owner && lead.status === 'open') {
    const stages = [...req.business.pipelineStages].sort((a, b) => a.order - b.order);
    const quoteIndex = stages.findIndex((stage) => stage.key === 'quotation');
    const currentIndex = stages.findIndex((stage) => stage.key === lead.stage);
    if (quoteIndex >= 0 && currentIndex >= quoteIndex) lead.stage = stages.slice(0, quoteIndex).filter((stage) => !stage.isWon).at(-1)?.key || lead.stage;
  }
}

export function canReviewDiscount(req, lead) {
  if (isOwner(req.user)) return true;
  const requester = String(lead.discountApproval?.requestedBy?._id || lead.discountApproval?.requestedBy || '');
  return req.user.role === 'operational_manager' && requester !== String(req.user._id)
    && teamIds(req).some((id) => String(id) === requester);
}

export function assertQuotationStage(req, lead) {
  const stages = [...req.business.pipelineStages].sort((a, b) => a.order - b.order);
  const quoteIndex = stages.findIndex((stage) => stage.key === 'quotation');
  const currentIndex = stages.findIndex((stage) => stage.key === lead.stage);
  if (lead.status === 'won' || (quoteIndex >= 0 && currentIndex >= quoteIndex)) assertDiscountApproved(lead);
}
