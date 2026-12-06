// Platform-wide defaults. The Super Admin can change most of these in Platform settings; new
// businesses copy them when they are created, and each business can then tune its own copy.

export const ROLES = ['super_admin', 'business_admin', 'admin', 'agent'];
export const BUSINESS_ROLES = ['business_admin', 'admin', 'agent'];

export const DEFAULT_STAGES = [
  { key: 'identified', name: 'Identified', color: '#64748b' },
  { key: 'demo', name: 'Demo', color: '#0ea5e9' },
  { key: 'quotation', name: 'Quotation', color: '#8b5cf6' },
  { key: 'approval_pending', name: 'Approval pending', color: '#f59e0b' },
  { key: 'approval_received', name: 'Approval received', color: '#14b8a6' },
  { key: 'order_closed', name: 'Order closed', color: '#16a34a', isWon: true },
].map((stage, index) => ({ isWon: false, ...stage, order: index + 1 }));

// The stage set every business had before 6 Dec 2026, and where its leads move to.
export const LEGACY_STAGE_KEYS = ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'];
export const LEGACY_STAGE_MAP = { new: 'identified', contacted: 'identified', qualified: 'demo', proposal: 'quotation', won: 'order_closed', lost: 'identified' };

export const DEFAULT_SOURCES = ['Website', 'Referral', 'Cold call', 'Walk-in', 'WhatsApp', 'Facebook / Instagram', 'Google Ads', 'IndiaMART', 'Justdial', 'Existing customer', 'Event / Exhibition', 'Other'];

export const DEFAULT_LOST_REASONS = ['Price too high', 'Went with a competitor', 'No requirement now', 'Not reachable', 'Budget not approved', 'Other'];

export const FEATURE_KEYS = ['catalog', 'customers', 'gstLookup', 'pipeline', 'followUps', 'reports', 'export'];
export const DEFAULT_FEATURES = { catalog: false, customers: true, gstLookup: true, pipeline: true, followUps: true, reports: true, export: true };

export const RULE_KEYS = ['agentsSeeAllLeads', 'agentsSeeAllCustomers', 'agentsEditPrices', 'agentsExport', 'adminsDeleteLeads'];
export const DEFAULT_RULES = { agentsSeeAllLeads: false, agentsSeeAllCustomers: false, agentsEditPrices: true, agentsExport: false, adminsDeleteLeads: false };

export const DEFAULT_CATALOG_SETTINGS = { label: 'Products', otherLabel: 'Others', gstRate: 18, quoteValidityDays: 15, quoteTerms: '', bankDetails: '' };

export const ACCENTS = ['ember', 'indigo', 'teal', 'blue', 'emerald', 'rose'];
export const PRIORITIES = ['hot', 'warm', 'cold'];
export const SUBSCRIPTION_STATUSES = ['trial', 'active', 'suspended', 'cancelled'];
export const ACTIVITY_TYPES = ['note', 'call', 'meeting', 'whatsapp', 'email', 'stage', 'status', 'assignment', 'quote', 'followup', 'system'];
export const LOGGABLE_ACTIVITY_TYPES = ['note', 'call', 'meeting', 'whatsapp', 'email'];

export const clone = (value) => JSON.parse(JSON.stringify(value));
