import {
  Bot, Briefcase, Cloud, Contact, Database, Globe, Headset, Layers, Mail, Megaphone, MessageCircle, MessageSquareText,
  MessagesSquare, Mic, Package, PhoneCall, Radio, Receipt, Send, Smartphone, Sparkles, Store, Workflow, Zap,
} from 'lucide-react';

export const ROLE_LABELS = { super_admin: 'Super Admin', business_admin: 'Business Admin', operational_manager: 'Operational Manager', admin: 'Admin', agent: 'Agent / Employee' };

export const ROLE_INFO = {
  business_admin: 'Full access to this business — team, settings, catalog, reports and every lead.',
  admin: 'Works every lead and customer, assigns leads and adds Agents.',
  operational_manager: 'Manages their team, sees their leads and customers, and approves member discounts.',
  agent: 'Creates leads and customers under an Operational Manager. Discounts go for approval.',
};

export const FEATURES = [
  { key: 'catalog', label: 'Product catalog & quotations', description: 'Catalog cards (like JustConnect) to pick plans from when creating a lead, with quotes and printable quotations.' },
  { key: 'customers', label: 'Customers', description: 'A customer directory with contact, GST and address details.' },
  { key: 'gstLookup', label: 'GST auto-fill', description: 'Fill business name and address from a GST number (uses the provider set in Platform → GST lookup).' },
  { key: 'pipeline', label: 'Pipeline board', description: 'Drag leads between stages on a board.' },
  { key: 'followUps', label: 'Follow-ups', description: 'A daily list of overdue and upcoming follow-ups.' },
  { key: 'reports', label: 'Reports', description: 'Funnel, team, product, source and trend reports.' },
  { key: 'export', label: 'CSV export', description: 'Download leads as a spreadsheet.' },
  { key: 'whatsapp', label: 'WhatsApp', description: 'Send messages and approved quotations to customers from a connected JustConnect WhatsApp number.' },
  { key: 'email', label: 'Email', description: 'Send emails and approved quotations to customers from the business’s own address, through its Brevo account.' },
];

export const RULES = [
  { key: 'agentsSeeAllLeads', label: 'Agents see every lead', description: 'Off: Agents see only leads they created or that are assigned to them.' },
  { key: 'agentsSeeAllCustomers', label: 'Agents see every customer', description: 'Off: Agents see only their own customers.' },
  { key: 'agentsEditPrices', label: 'Agents can change quoted prices and give discounts', description: 'Off: Agents quote catalog prices as they are, without discounts. Prices on request can always be filled in.' },
  { key: 'agentsExport', label: 'Agents can export leads', description: 'Needs CSV export to be switched on for the business.' },
  { key: 'teamDeletesLeads', label: 'Admins and Agents can delete leads', description: 'Agents can delete only their own leads. A deleted lead goes to the Super Admin, who can restore it. Off: only the Business Admin can delete leads.' },
];

export const PRIORITIES = [
  { key: 'hot', label: 'Hot' },
  { key: 'warm', label: 'Warm' },
  { key: 'cold', label: 'Cold' },
];

export const ACCENTS = {
  ember: { label: 'Ember', accent: '#f97316', strong: '#c2410c', soft: '#fff3eb', ring: 'rgba(249, 115, 22, 0.28)' },
  indigo: { label: 'Indigo', accent: '#6366f1', strong: '#4f46e5', soft: '#eef2ff', ring: 'rgba(99, 102, 241, 0.28)' },
  teal: { label: 'Teal', accent: '#14b8a6', strong: '#0f766e', soft: '#ecfdf9', ring: 'rgba(20, 184, 166, 0.28)' },
  blue: { label: 'Blue', accent: '#3b82f6', strong: '#2563eb', soft: '#eff6ff', ring: 'rgba(59, 130, 246, 0.28)' },
  emerald: { label: 'Emerald', accent: '#10b981', strong: '#047857', soft: '#ecfdf5', ring: 'rgba(16, 185, 129, 0.28)' },
  rose: { label: 'Rose', accent: '#f43f5e', strong: '#be123c', soft: '#fff1f3', ring: 'rgba(244, 63, 94, 0.28)' },
};

// Sets the base accent colours on <html>. The text, border and tint colours are worked
// out from these in base.css, separately for the light and dark themes.
export function applyAccent(key) {
  const accent = ACCENTS[key] || ACCENTS.ember;
  const root = document.documentElement.style;
  root.setProperty('--accent', accent.accent);
  root.setProperty('--accent-deep', accent.strong);
  root.setProperty('--accent-tint', accent.soft);
  root.setProperty('--accent-ring', accent.ring);
}

export const PRODUCT_ICONS = {
  'message-circle': MessageCircle, 'phone-call': PhoneCall, 'message-square-text': MessageSquareText, 'messages-square': MessagesSquare,
  bot: Bot, megaphone: Megaphone, contact: Contact, receipt: Receipt, send: Send, layers: Layers, smartphone: Smartphone, mail: Mail,
  globe: Globe, database: Database, cloud: Cloud, headset: Headset, mic: Mic, radio: Radio, workflow: Workflow, sparkles: Sparkles,
  briefcase: Briefcase, package: Package, store: Store, zap: Zap,
};
export const productIcon = (key) => PRODUCT_ICONS[key] || Package;

export const PRODUCT_COLORS = ['#16a34a', '#2563eb', '#0891b2', '#7c3aed', '#db2777', '#ea580c', '#0f766e', '#4f46e5', '#15803d', '#475569', '#dc2626', '#ca8a04'];
export const STAGE_COLORS = ['#64748b', '#0ea5e9', '#8b5cf6', '#f59e0b', '#14b8a6', '#16a34a', '#2563eb', '#db2777', '#ea580c', '#dc2626'];

export const SUBSCRIPTION_LABELS = { trial: 'Trial', active: 'Active', suspended: 'Suspended', cancelled: 'Cancelled' };
