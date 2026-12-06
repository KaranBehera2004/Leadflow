import {
  DEFAULT_CATALOG_SETTINGS, DEFAULT_FEATURES, DEFAULT_LOST_REASONS, DEFAULT_RULES, DEFAULT_SOURCES, DEFAULT_STAGES,
  LEGACY_STAGE_KEYS, LEGACY_STAGE_MAP, clone,
} from './config/defaults.js';
import Business from './models/Business.js';
import Customer from './models/Customer.js';
import Lead from './models/Lead.js';
import Platform from './models/Platform.js';
import User from './models/User.js';

// Brings data written by the first version of the app (before 6 Dec 2026) up to date. Safe to run
// on every start: each step only touches records that still need it.
export async function migrate() {
  const notes = [];

  // The product was renamed from Flowdesk to LeadFlow (6 Dec 2026). A name the Super Admin chose is kept.
  const renamed = await Platform.collection.updateMany({ appName: 'Flowdesk' }, { $set: { appName: 'LeadFlow' } });
  if (renamed.modifiedCount) notes.push('The app name is now LeadFlow');

  const supervisors = await User.collection.updateMany({ role: 'supervisor' }, { $set: { role: 'admin' } });
  if (supervisors.modifiedCount) notes.push(`${supervisors.modifiedCount} Supervisor account(s) are now Admins`);

  const businesses = await Business.collection.find({}).toArray();
  for (const business of businesses) {
    const set = {};
    const unset = {};
    const keys = (business.pipelineStages || []).map((stage) => stage.key);
    const legacy = keys.length === LEGACY_STAGE_KEYS.length && LEGACY_STAGE_KEYS.every((key) => keys.includes(key));
    if (!keys.length || legacy) set.pipelineStages = clone(DEFAULT_STAGES);
    if (legacy) {
      for (const [from, to] of Object.entries(LEGACY_STAGE_MAP)) {
        const status = from === 'won' ? 'won' : from === 'lost' ? 'lost' : undefined;
        await Lead.collection.updateMany({ business: business._id, stage: from }, { $set: { stage: to, ...(status ? { status } : {}) } });
      }
      notes.push(`${business.name}: pipeline changed to Identified → Order closed`);
    } else if (keys.length && !(business.pipelineStages || []).some((stage) => stage.isWon)) {
      // Older stage lists marked the end with isClosed; the last one becomes the won stage.
      const stages = [...business.pipelineStages].sort((a, b) => a.order - b.order);
      set.pipelineStages = stages.map((stage, index) => ({ key: stage.key, name: stage.name, color: stage.color || '#64748b', order: index + 1, isWon: index === stages.length - 1 }));
    }
    for (const [key, value] of Object.entries(DEFAULT_FEATURES)) if (business.features?.[key] === undefined) set[`features.${key}`] = value;
    for (const [key, value] of Object.entries(DEFAULT_RULES)) if (business.rules?.[key] === undefined) set[`rules.${key}`] = value;
    for (const [key, value] of Object.entries(DEFAULT_CATALOG_SETTINGS)) if (business.catalogSettings?.[key] === undefined) set[`catalogSettings.${key}`] = value;
    if (!Array.isArray(business.sources)) set.sources = [...DEFAULT_SOURCES];
    if (!Array.isArray(business.lostReasons)) set.lostReasons = [...DEFAULT_LOST_REASONS];
    if (business.limits?.users === undefined) set['limits.users'] = 25;
    if (business.limits?.leads === undefined) set['limits.leads'] = business.leadLimit || 10000;
    if (business.leadLimit !== undefined) unset.leadLimit = '';
    if (business.counters?.lead === undefined) {
      const last = await Lead.collection.find({ business: business._id, number: { $type: 'number' } }).sort({ number: -1 }).limit(1).toArray();
      set['counters.lead'] = last[0]?.number || 0;
    }
    if (Object.keys(set).length || Object.keys(unset).length) {
      await Business.collection.updateOne({ _id: business._id }, { ...(Object.keys(set).length ? { $set: set } : {}), ...(Object.keys(unset).length ? { $unset: unset } : {}) });
    }
  }

  // Leads from the first version held the contact details themselves; move them onto customers.
  const oldLeads = await Lead.collection.find({ customer: { $exists: false } }).toArray();
  for (const lead of oldLeads) {
    const contactName = [lead.firstName, lead.lastName].filter(Boolean).join(' ') || 'Unknown contact';
    const customer = await Customer.collection.insertOne({
      business: lead.business, companyName: lead.company || '', contactName, phone: lead.phone || '-', email: lead.email || '',
      address: { country: 'India' }, type: lead.stage === 'won' ? 'customer' : 'prospect', source: lead.source || '',
      owner: lead.assignedTo || null, createdBy: lead.createdBy, createdAt: lead.createdAt || new Date(), updatedAt: new Date(),
    });
    const counter = await Business.collection.findOneAndUpdate({ _id: lead.business }, { $inc: { 'counters.lead': 1 } }, { returnDocument: 'after' });
    await Lead.collection.updateOne({ _id: lead._id }, {
      $set: {
        customer: customer.insertedId,
        title: lead.title || (lead.company ? `${lead.company} enquiry` : `${contactName} enquiry`),
        number: lead.number || counter?.counters?.lead || 1,
        type: lead.type || 'other',
        status: lead.status || 'open',
        priority: lead.priority || 'warm',
        items: lead.items || [],
      },
      $unset: { firstName: '', lastName: '', email: '', phone: '', company: '', score: '' },
    });
  }
  if (oldLeads.length) notes.push(`${oldLeads.length} older lead(s) now have customer records`);

  // Build the indexes this version relies on (unique lead numbers, one customer per GSTIN).
  await Promise.all([Lead.createIndexes(), Customer.createIndexes()]);
  return notes;
}
