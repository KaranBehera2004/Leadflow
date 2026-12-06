import { Router } from 'express';
import { protect, requireFeature, workspace } from '../middleware/auth.js';
import { isOwner } from '../lib/access.js';
import { cleanProduct, loadJustConnect, PRODUCT_ICONS } from '../lib/catalog.js';
import { badRequest, forbidden, isId, notFound, wrap } from '../lib/http.js';
import Lead from '../models/Lead.js';
import Product from '../models/Product.js';

const router = Router();
router.use(protect, workspace, requireFeature('catalog'));

const ownersOnly = (req, res, next) => (isOwner(req.user) ? next() : next(forbidden('Only the Business Admin can change the catalog.')));

router.get('/', wrap(async (req, res) => {
  const showAll = isOwner(req.user) && req.query.all === '1';
  const products = await Product.find({ business: req.business._id, ...(showAll ? {} : { isActive: true }) }).sort({ order: 1, createdAt: 1 });
  return res.json({ settings: req.business.catalogSettings, products, icons: PRODUCT_ICONS });
}));

router.post('/products', ownersOnly, wrap(async (req, res) => {
  const last = await Product.findOne({ business: req.business._id }).sort({ order: -1 }).select('order').lean();
  const product = await Product.create({ ...cleanProduct(req.body), business: req.business._id, order: (last?.order || 0) + 1, updatedBy: req.user._id });
  return res.status(201).json({ product });
}));

router.put('/products/:id', ownersOnly, wrap(async (req, res) => {
  if (!isId(req.params.id)) throw notFound('Product not found.');
  const product = await Product.findOne({ _id: req.params.id, business: req.business._id });
  if (!product) throw notFound('Product not found.');
  product.set({ ...cleanProduct(req.body), updatedBy: req.user._id });
  await product.save();
  return res.json({ product });
}));

router.patch('/products/:id', ownersOnly, wrap(async (req, res) => {
  if (!isId(req.params.id)) throw notFound('Product not found.');
  const product = await Product.findOne({ _id: req.params.id, business: req.business._id });
  if (!product) throw notFound('Product not found.');
  if (typeof req.body.isActive === 'boolean') product.isActive = req.body.isActive;
  product.updatedBy = req.user._id;
  await product.save();
  return res.json({ product });
}));

router.delete('/products/:id', ownersOnly, wrap(async (req, res) => {
  if (!isId(req.params.id)) throw notFound('Product not found.');
  const product = await Product.findOneAndDelete({ _id: req.params.id, business: req.business._id });
  if (!product) throw notFound('Product not found.');
  // Quotes keep their own copy of the product, so old leads are not affected.
  const quotedIn = await Lead.countDocuments({ business: req.business._id, 'items.product': product._id });
  return res.json({ ok: true, quotedIn });
}));

router.post('/reorder', ownersOnly, wrap(async (req, res) => {
  const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).filter(isId);
  if (!ids.length) throw badRequest('Send the products in their new order.');
  await Product.bulkWrite(ids.map((id, index) => ({ updateOne: { filter: { _id: id, business: req.business._id }, update: { $set: { order: index + 1 } } } })));
  return res.json({ ok: true });
}));

router.post('/template', ownersOnly, wrap(async (req, res) => {
  if (req.body.template !== 'justconnect') throw badRequest('Unknown catalog template.');
  const added = await loadJustConnect(req.business, { replace: req.body.replace === true, actor: req.user._id });
  const products = await Product.find({ business: req.business._id }).sort({ order: 1, createdAt: 1 });
  return res.json({ added, products, settings: req.business.catalogSettings });
}));

export default router;
