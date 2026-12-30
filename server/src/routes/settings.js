import { Router } from 'express';
import { protect, workspace } from '../middleware/auth.js';
import { isOwner, permissionsFor } from '../lib/access.js';
import {
  approvalFor, assertStagesRemovable, checkedCatalogSettings, normalizeStages, pickList, pickProfile, pickQuotationSettings, pickRules, workspaceView,
} from '../lib/business.js';
import { forbidden, wrap } from '../lib/http.js';

const router = Router();
router.use(protect, workspace);

// Everything the screens need about the current business, plus what this person may do in it.
router.get('/', wrap(async (req, res) => res.json({ business: workspaceView(req.business), permissions: permissionsFor(req) })));

// Business Admin (and Super Admin) settings. Features, limits and plan stay with the Super Admin.
router.patch('/', wrap(async (req, res) => {
  if (!isOwner(req.user)) throw forbidden('Only the Business Admin can change business settings.');
  const { business } = req;
  const body = req.body;
  if (body.profile) business.set(pickProfile(body.profile));
  if (body.pipelineStages !== undefined) {
    const stages = normalizeStages(body.pipelineStages);
    await assertStagesRemovable(business, stages);
    business.pipelineStages = stages;
  }
  if (body.sources !== undefined) business.sources = pickList(body.sources);
  if (body.lostReasons !== undefined) business.lostReasons = pickList(body.lostReasons);
  if (body.rules) Object.entries(pickRules(body.rules)).forEach(([key, value]) => business.set(`rules.${key}`, value));
  if (body.catalogSettings) Object.entries(checkedCatalogSettings(body.catalogSettings)).forEach(([key, value]) => business.set(`catalogSettings.${key}`, value));
  if (body.quotationSettings) {
    const design = pickQuotationSettings(body.quotationSettings);
    if (design.approval) design.approvalFor = approvalFor(business, design.approval);
    Object.entries(design).forEach(([key, value]) => business.set(`quotationSettings.${key}`, value));
  }
  await business.save();
  return res.json({ business: workspaceView(business), permissions: permissionsFor(req) });
}));

export default router;
