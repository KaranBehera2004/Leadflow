import { Router } from 'express';
import { protect, workspace } from '../middleware/auth.js';
import { canEditLead, canSeeLead, leadScope } from '../lib/access.js';
import { canReviewDiscount, pricingSnapshot, requestDiscountApproval } from '../lib/discountApproval.js';
import { badRequest, forbidden, isId, notFound, str, wrap } from '../lib/http.js';
import { PEOPLE, populateLead } from '../lib/leadView.js';
import { hasDiscount } from '../lib/quote.js';
import Lead from '../models/Lead.js';

const router = Router();
router.use(protect, workspace);

router.get('/summary', wrap(async (req, res) => {
  const pending = await Lead.countDocuments({ ...leadScope(req), 'discountApproval.status': 'pending' });
  return res.json({ pending });
}));

router.get('/', wrap(async (req, res) => {
  const scope = { ...leadScope(req), 'discountApproval.status': { $in: ['pending', 'approved', 'rejected'] } };
  const filter = { ...scope };
  if (['pending', 'approved', 'rejected'].includes(req.query.status)) filter['discountApproval.status'] = req.query.status;
  const [leads, totals] = await Promise.all([
    Lead.find(filter).select('number title customer items discount quote value assignedTo createdBy discountApproval createdAt updatedAt')
      .populate('customer', 'companyName contactName').populate('discountApproval.requestedBy', PEOPLE).populate('discountApproval.reviewedBy', PEOPLE)
      .sort({ 'discountApproval.requestedAt': -1 }).limit(300),
    Lead.aggregate([{ $match: scope }, { $group: { _id: '$discountApproval.status', count: { $sum: 1 } } }]),
  ]);
  return res.json({ leads, counts: Object.fromEntries(totals.map((row) => [row._id, row.count])) });
}));

router.post('/lead/:id/:action', wrap(async (req, res) => {
  if (!isId(req.params.id)) throw notFound('Lead not found.');
  const lead = await Lead.findOne({ _id: req.params.id, business: req.business._id }).select('+discountApproval.snapshot');
  if (!lead || !canSeeLead(req, lead)) throw notFound('Lead not found.');
  const { action } = req.params;
  if (action === 'submit') {
    if (!canEditLead(req, lead)) throw forbidden();
    if (!hasDiscount(lead.items, lead.discount)) throw badRequest('There is no discount to submit.');
    if (['pending', 'approved'].includes(lead.discountApproval?.status)) throw badRequest('This discount has already been submitted.');
    requestDiscountApproval(req, lead, { force: true });
  } else if (['approve', 'reject'].includes(action)) {
    if (!canReviewDiscount(req, lead)) throw forbidden('Only this member\'s Operational Manager or Business Admin can review the discount. Managers cannot approve their own requests.');
    if (lead.discountApproval?.status !== 'pending') throw badRequest('Only pending discount requests can be reviewed.');
    if (lead.discountApproval.snapshot !== pricingSnapshot(lead)) throw badRequest('The pricing has changed. Ask the member to resubmit the discount.');
    const note = str(req.body.note, 1000);
    if (action === 'reject' && !note) throw badRequest('Add a reason so the member knows what to change.');
    Object.assign(lead.discountApproval, { status: action === 'approve' ? 'approved' : 'rejected', reviewedBy: req.user._id, reviewedAt: new Date(), reviewNote: note });
    lead.activities.push({ type: 'quote', actor: req.user._id, text: `Discount ${action === 'approve' ? 'approved' : 'rejected'}${note ? `: ${note}` : ''}` });
  } else throw notFound('Unknown discount action.');
  await lead.save();
  await populateLead(lead);
  return res.json({ lead, canEdit: canEditLead(req, lead) });
}));

export default router;
