// The JustConnect product catalog for ImpactVibes, as given on 6 Dec 2026. A business gets it when
// the Super Admin creates it from the JustConnect template, or from Catalog → "Load JustConnect
// catalog". Every value stays editable in the Catalog screen afterwards.
//
// Line types: 'price' values are rupees (shown as ₹0.20 / message), 'text' values are shown as-is.

const price = (label, value, unit = '') => ({ label, value: String(value), unit, type: 'price' });
const text = (label, value, unit = '') => ({ label, value: String(value), unit, type: 'text' });

const wabaPlan = (name, unit, rental, wallet, marketing, utility, incoming, outgoing, extra = {}) => ({
  name,
  caption: 'Rental',
  price: rental,
  unit,
  lines: [
    price('Balance / wallet', wallet),
    price('Marketing message', marketing, 'message'),
    price('Utility / transaction message', utility, 'message'),
    price('Calling (incoming)', incoming, 'min'),
    price('Calling (outgoing)', outgoing, 'min'),
  ],
  ...extra,
});

// Bulk messaging is sold per message: the price is for one message and the quote's quantity is how
// many the customer buys (1 lakh by default), so the total is worked out: ₹0.12 × 1,00,000 = ₹12,000.
const perMessage = (name, rate, unit, qtyLabel, extra = {}) => ({
  name, caption: 'Bulk pricing', price: rate, unit, qty: 100000, qtyLabel, lines: [], ...extra,
});

// What these three cards were before 24 Dec 2026, so migrate.js can tell an untouched card (which
// it moves to per-message pricing) from one a business has edited (which it leaves alone).
export const OLD_MESSAGE_PLANS = {
  sms: { name: '1 lakh SMS', price: 16000 },
  rcs: { name: '1 lakh RCS', price: 45000 },
  'bulk-whatsapp': { name: 'Custom plan', price: null },
};

const onRequest = (name) => ({ name, caption: 'Pricing', price: null, unit: '', lines: [] });

export const JUSTCONNECT_SETTINGS = { label: 'JustConnect', otherLabel: 'Others' };

export const JUSTCONNECT_PRODUCTS = [
  {
    key: 'whatsapp-waba',
    name: 'WhatsApp (WABA)',
    tagline: 'WhatsApp Business API with a prepaid wallet for messages and calls',
    icon: 'message-circle',
    color: '#16a34a',
    plans: [
      wabaPlan('Monthly', 'month', 5000, 2500, 1, 0.2, 0.2, 0.5),
      wabaPlan('Quarterly', 'quarter', 15000, 9000, 0.97, 0.18, 0.18, 0.47),
      wabaPlan('Half-yearly', '6 months', 30000, 20000, 0.93, 0.18, 0.16, 0.46),
      wabaPlan('Yearly', 'year', 50000, 30000, 0.9, 0.16, 0.15, 0.44, { badge: 'Lowest rates' }),
    ],
  },
  {
    key: 'cloud-telephony',
    name: 'Cloud Telephony',
    tagline: 'Virtual landline and mobile numbers for your calling team',
    icon: 'phone-call',
    color: '#2563eb',
    note: 'Yearly billing only',
    plans: [
      { name: 'Virtual number — Landline', caption: 'Per user', price: 800, unit: 'user / year', qtyLabel: 'users', lines: [text('Payment mode', 'Yearly')] },
      { name: 'Virtual number — Mobile', caption: 'Per user', price: 1300, unit: 'user / year', qtyLabel: 'users', lines: [text('Payment mode', 'Yearly')] },
    ],
    addOns: [
      { name: 'WhatsApp', price: null, items: [] },
      { name: 'AI features', price: null, items: ['Transcription', 'Sentiment analysis', 'Call summary', 'Call score'] },
    ],
  },
  {
    key: 'sms',
    name: 'SMS',
    tagline: 'Bulk SMS for alerts, OTPs and promotions',
    icon: 'message-square-text',
    color: '#0891b2',
    plans: [
      perMessage('Per SMS', 0.16, 'SMS', 'SMS', { gst: true }),
    ],
  },
  {
    key: 'rcs',
    name: 'RCS',
    tagline: 'Rich, branded messages with images and buttons',
    icon: 'messages-square',
    color: '#7c3aed',
    plans: [
      perMessage('Per RCS message', 0.45, 'message', 'messages'),
    ],
  },
  {
    key: 'ai-voice-bots',
    name: 'AI Voice Bots',
    tagline: 'Voice bots that talk to your customers in their language',
    icon: 'bot',
    color: '#db2777',
    details: [text('Languages', 'Telugu, Hindi, English'), price('Pricing', 5, 'min')],
    plans: [
      {
        name: 'Monthly',
        caption: 'Subscription',
        price: 10000,
        unit: 'month',
        setupFee: 50000,
        setupLabel: 'One-time cost (OTC)',
        lines: [text('Free minutes', '1600', 'mins / month'), price('After free minutes', 5, 'min')],
      },
    ],
  },
  {
    key: 'obd',
    name: 'OBD / Audio campaign',
    tagline: 'Outbound voice broadcasts with a recorded message',
    icon: 'megaphone',
    color: '#ea580c',
    plans: [
      { name: '15-second clip', caption: 'Per call', price: 0.12, unit: 'call', qty: 100000, qtyLabel: 'calls', lines: [text('Volume', '1 lakh calls'), text('Clip length', '15 sec')] },
      { name: '30-second clip', caption: 'Per call', price: 0.2, unit: 'call', qty: 100000, qtyLabel: 'calls', lines: [text('Volume', '1 lakh calls'), text('Clip length', '30 sec')] },
    ],
  },
  { key: 'crm', name: 'CRM', tagline: 'Lead, customer and follow-up management for sales teams', icon: 'contact', color: '#0f766e', plans: [onRequest('Custom plan')] },
  { key: 'billing-app', name: 'Billing app', tagline: 'GST billing, invoices and payment tracking', icon: 'receipt', color: '#4f46e5', plans: [onRequest('Custom plan')] },
  {
    key: 'bulk-whatsapp',
    name: 'Bulk WhatsApp',
    tagline: 'Bulk WhatsApp messaging campaigns',
    icon: 'send',
    color: '#15803d',
    plans: [perMessage('Per WhatsApp message', 0.12, 'message', 'messages', { gst: true })],
  },
  { key: 'others', name: 'Others', tagline: 'Any other JustConnect service, priced as agreed', icon: 'layers', color: '#475569', plans: [onRequest('Custom requirement')] },
];
