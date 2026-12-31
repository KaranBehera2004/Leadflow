// Platform-wide defaults. The Super Admin can change most of these in Platform settings; new
// businesses copy them when they are created, and each business can then tune its own copy.

export const ROLES = ['super_admin', 'business_admin', 'operational_manager', 'admin', 'agent'];
export const BUSINESS_ROLES = ['business_admin', 'operational_manager', 'admin', 'agent'];
export const ROLE_NAMES = { super_admin: 'Super Admin', business_admin: 'Business Admin', operational_manager: 'Operational Manager', admin: 'Admin', agent: 'Agent' };
// Where a WhatsApp template's {{1}}, {{2}}… take their values from (Send WhatsApp → Template). The
// screens work the values out (client/src/lib/templateFields.js); the business can save the choice.
export const TEMPLATE_FIELD_KEYS = [
  'customerName', 'companyName', 'brand', 'businessName', 'requirement', 'leadNumber', 'quotationNumber', 'productName', 'quantity',
  'unitPrice', 'totalAmount', 'quotationDate', 'validityDate', 'senderName', 'senderPhone', 'ownerName', 'today', 'custom',
];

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

// whatsapp: sending from a connected JustConnect WhatsApp account (Settings → WhatsApp), added 7 Dec 2026.
// email: sending from the business's own Brevo account (Settings → Email), added 26 Dec 2026.
export const FEATURE_KEYS = ['catalog', 'customers', 'gstLookup', 'pipeline', 'followUps', 'reports', 'export', 'whatsapp', 'email'];
export const DEFAULT_FEATURES = { catalog: false, customers: true, gstLookup: true, pipeline: true, followUps: true, reports: true, export: true, whatsapp: true, email: true };

// teamDeletesLeads: Admins (any lead) and Agents (their own) may delete leads. A deleted lead goes to
// the Super Admin, who can restore it, so it is on by default. It replaced adminsDeleteLeads (7 Dec 2026).
export const RULE_KEYS = ['agentsSeeAllLeads', 'agentsSeeAllCustomers', 'agentsEditPrices', 'agentsExport', 'teamDeletesLeads'];
export const DEFAULT_RULES = { agentsSeeAllLeads: false, agentsSeeAllCustomers: false, agentsEditPrices: true, agentsExport: false, teamDeletesLeads: true };

// payment: what a quotation says about paying, under "Bank information". The account itself (`bank`, lib/payment.js)
// starts empty; bankDetails is anything else about paying, in the business's own words.
export const DEFAULT_CATALOG_SETTINGS = {
  label: 'Products', otherLabel: 'Others', gstRate: 18, quoteValidityDays: 15, quoteTerms: '', bankDetails: '',
  payment: { mode: 'Prepaid', terms: '100% advance payment', validity: '1 Year' },
};

// Quotations: how the PDF looks (Business Admin → Quotation design) and who must approve one
// before it can be downloaded. Terms, bank details, validity and GST rate stay in catalogSettings.
// Layouts: lib/quotationPdf.js STYLES, and the client's QuotationDesign TEMPLATES.
export const QUOTATION_TEMPLATES = ['modern', 'classic', 'minimal', 'banner', 'corporate', 'elegant', 'stripe', 'boxed', 'letterhead', 'soft'];
export const QUOTATION_PAPERS = ['A4', 'LETTER'];
export const QUOTATION_DENSITIES = ['comfortable', 'compact'];
export const LOGO_SIZES = ['small', 'medium', 'large'];
// Whose quotations wait for the Business Admin. agents: only Agents'; all: everyone's but the Business Admin's own;
// none: nobody's, as quotation approval is switched off (the Business Admin can do that at any time). Discounts have
// an approval of their own (lib/discountApproval.js), which this never changes.
export const QUOTATION_APPROVAL = ['agents', 'all', 'none'];
export const QUOTATION_STATUSES = ['draft', 'pending', 'approved', 'changes'];
export const QUOTATION_ASSETS = ['logo', 'signature', 'stamp'];
export const QUOTATION_COLUMNS = ['hsn', 'qty', 'rate', 'tax', 'amount'];
export const DEFAULT_QUOTATION_SETTINGS = {
  template: 'modern',
  accent: '#c2410c',
  paper: 'A4',
  density: 'comfortable',
  title: 'Quotation',
  numberPrefix: 'QT-',
  logoSize: 'medium',
  showBusinessName: true,
  showAddress: true,
  showContact: true,
  showGstin: true,
  customerHeading: 'Quotation for',
  showAttention: true,
  showCustomerGstin: true,
  showSubject: true,
  intro: 'Dear {contact},\n\nThank you for your time and interest. As discussed, please find our quotation for {subject} below.',
  columns: { hsn: false, qty: true, rate: true, tax: false, amount: true },
  hsnCode: '',
  showItemDetails: true,
  splitGst: true,
  showAmountInWords: true,
  showTerms: true,
  showBank: true,
  closing: 'We look forward to working with you.',
  signatoryName: '',
  signatoryTitle: 'Authorised signatory',
  showSignature: true,
  footerNote: 'This is a computer-generated quotation.',
  showPageNumbers: true,
  approval: 'agents',
  approvalFor: 'agents', // whose it is again once approval is switched back on
  moveStages: true,
};

// The strong shade of each accent colour, as in client/src/lib/meta.js: buttons in emails have it too.
export const ACCENT_COLORS = { ember: '#c2410c', indigo: '#4f46e5', teal: '#0f766e', blue: '#2563eb', emerald: '#047857', rose: '#be123c' };
export const ACCENTS = Object.keys(ACCENT_COLORS);
export const PRIORITIES = ['hot', 'warm', 'cold'];
export const SUBSCRIPTION_STATUSES = ['trial', 'active', 'suspended', 'cancelled'];
export const ACTIVITY_TYPES = ['note', 'call', 'meeting', 'whatsapp', 'email', 'stage', 'status', 'assignment', 'quote', 'quotation', 'followup', 'system'];
export const LOGGABLE_ACTIVITY_TYPES = ['note', 'call', 'meeting', 'whatsapp', 'email'];

// ---------- Emails sent from LeadFlow (routes/email.js) ----------
// Where a customer's reply goes: to the person who sent the email (their sign-in address), or to the
// address the email came from.
export const EMAIL_REPLY_TO = ['person', 'from'];
// What is known of an email to one person, in the order a later report replaces an earlier one.
export const EMAIL_STATUSES = ['sent', 'deferred', 'soft_bounce', 'delivered', 'opened', 'clicked', 'unsubscribed', 'hard_bounce', 'invalid', 'blocked', 'error', 'spam'];
export const EMAIL_PROBLEMS = ['soft_bounce', 'hard_bounce', 'invalid', 'blocked', 'error', 'spam'];
export const EMAIL_LIMITS = { senders: 10, people: 10, newLeadCc: 10, templates: 30, files: 5, fileBytes: 4 * 1024 * 1024, totalBytes: 10 * 1024 * 1024 };
// Who gets the email LeadFlow sends by itself when a lead is added (lib/leadEmail.js). agent: who created the
// lead, and who it is assigned to; manager: their Operational Manager; admins: every Business Admin. Anyone else the
// Business Admin wants gets a copy (emailOptions.newLeadCc).
export const NEW_LEAD_EMAIL = { agent: true, manager: true, admins: true };
export const EMAIL_FILE_TYPES = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'csv', 'txt', 'rtf', 'odt', 'ods', 'jpg', 'jpeg', 'png', 'gif', 'zip', 'ics'];
// Ready emails (Send email → Template) until a business saves its own in Settings → Email. The {…}
// blanks fill from the lead (client/src/lib/email.js BLANKS); quotation: the approved PDF goes with it.
const SIGN_OFF = 'Regards,\n{me}\n{my_phone}\n{business}';
export const DEFAULT_EMAIL_TEMPLATES = [
  {
    id: 'introduction',
    name: 'Introduction',
    subject: 'Introduction from {business}',
    body: `Dear {contact},\n\nThank you for your interest in {business}.\n\nI am your point of contact for {requirement}. Please tell me a good time to call you, or reply to this email with your questions.\n\n${SIGN_OFF}`,
    quotation: false,
  },
  {
    id: 'quotation',
    name: 'Quotation',
    subject: 'Quotation {quotation} from {business}',
    body: `Dear {contact},\n\nThank you for your time. Please find attached our quotation {quotation} for {requirement}.\n\nTotal: {total}\nValid till: {validity}\n\nIf you would like any change, please reply to this email or call me.\n\n${SIGN_OFF}`,
    quotation: true,
  },
  {
    id: 'follow-up',
    name: 'Follow-up',
    subject: 'Following up on {requirement}',
    body: `Dear {contact},\n\nI am writing to follow up on {requirement}. Have you had time to look at it?\n\nIf you have questions or need any change, please reply to this email or tell me a good time to call.\n\n${SIGN_OFF}`,
    quotation: false,
  },
  {
    id: 'demo',
    name: 'Demo invitation',
    subject: 'Demo of {requirement}',
    body: `Dear {contact},\n\nWe would like to show you {requirement} in a short demo and answer your questions.\n\nPlease reply with a day and time that suits you.\n\n${SIGN_OFF}`,
    quotation: false,
  },
  {
    id: 'thank-you',
    name: 'Thank you for the order',
    subject: 'Thank you for choosing {business}',
    body: `Dear {contact},\n\nThank you for your order for {requirement}. We are glad to work with you.\n\nOur team will contact you about the next steps. If you need anything before that, please reply to this email.\n\n${SIGN_OFF}`,
    quotation: false,
  },
];

export const clone = (value) => JSON.parse(JSON.stringify(value));
