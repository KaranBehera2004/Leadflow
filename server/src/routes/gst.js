import { Router } from 'express';
import { protect, workspace } from '../middleware/auth.js';
import { canSeeCustomer } from '../lib/access.js';
import { inspectGstin } from '../lib/gstin.js';
import { wrap } from '../lib/http.js';
import Customer from '../models/Customer.js';
import { getPlatform } from '../models/Platform.js';
import { lookupTaxpayer, providerReady } from '../services/gstLookup.js';

const router = Router();
router.use(protect, workspace);

const fullName = (user) => [user?.firstName, user?.lastName].filter(Boolean).join(' ');

// GST details already saved on a customer — only the GST fields, never the contact details.
const fromCustomer = (customer) => ({
  legalName: customer.legalName,
  tradeName: customer.tradeName,
  status: customer.gstStatus,
  registeredOn: customer.gstRegisteredOn,
  constitution: customer.constitution,
  taxpayerType: customer.taxpayerType,
  natureOfBusiness: customer.natureOfBusiness || [],
  companyName: customer.companyName,
  address: customer.address || {},
});

// GET /gst/:gstin — in order: a customer of this business with that GSTIN, then the GST provider
// (when the Super Admin has set one up and GST auto-fill is on), then what the number itself says.
router.get('/:gstin', wrap(async (req, res) => {
  const check = inspectGstin(req.params.gstin);
  const result = { ...check, found: false, source: 'number', data: null, existingCustomer: null, providerReady: false, providerError: '' };
  if (!check.valid) return res.json(result);

  const existing = await Customer.findOne({ business: req.business._id, gstin: check.gstin }).populate('owner createdBy', 'firstName lastName');
  if (existing) {
    const visible = await canSeeCustomer(req, existing);
    result.existingCustomer = { _id: visible ? existing._id : null, name: existing.displayName, owner: fullName(existing.owner || existing.createdBy), visible };
    result.found = true;
    result.source = 'customer';
    result.data = fromCustomer(existing);
    return res.json(result);
  }

  const platform = await getPlatform();
  result.providerReady = providerReady(platform.gst);
  const allowed = req.user.role === 'super_admin' || req.business.features?.gstLookup === true;
  if (!allowed) {
    result.providerError = 'GST auto-fill is switched off for this business.';
  } else if (result.providerReady) {
    try {
      const { data, cached } = await lookupTaxpayer(check.gstin, platform.gst);
      Object.assign(result, { found: true, source: 'provider', data, cached });
    } catch (error) {
      result.providerError = error.message;
    }
  }
  return res.json(result);
}));

export default router;
