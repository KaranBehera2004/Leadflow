import { quotationSettingsOf } from './business.js';
import { HEX, on, readable } from './colors.js';
import { ROLE_NAMES } from '../config/defaults.js';
import { escapeHtml, withLinks } from './email.js';
import { str } from './http.js';
import { personName } from './quotation.js';
import { discountText, lineAmount, lineDiscount, lineValue, priceNegotiated, rateNegotiated, round2, rupees, unitPriceText } from './quote.js';
import { addressLines, longDate, longDateTime } from './words.js';

// What the email about a new lead says and how it looks (lib/leadEmail.js sends it). Mail apps know only a
// part of HTML: layout comes from tables, every cell carries its own style, and nothing needs a script or a
// file from elsewhere except the logo. The same words also go as plain text.

export const leadNumber = (lead) => `LD-${String(lead.number).padStart(4, '0')}`;
export const withRole = (user) => `${personName(user)} (${ROLE_NAMES[user.role] || user.role})`;

// ---------- What it says ----------
// A fact is [name, value] or [name, value, html], where the value also has a look of its own in the email.

const PRIORITY = { hot: ['Hot', '#b91c1c', '#fee2e2'], warm: ['Warm', '#92400e', '#fef3c7'], cold: ['Cold', '#1d4ed8', '#dbeafe'] };
const link = (address, text) => `<a href="${escapeHtml(address)}" style="color:#1d4ed8;text-decoration:none">${escapeHtml(text)}</a>`;
const phone = (name, number) => [name, number, link(`tel:${String(number).replace(/[^\d+]/g, '')}`, number)];
const website = (value) => ['Website', value, /^(https?:\/\/)?[\w-]+(\.[\w-]+)+/i.test(value) ? link(/^https?:/i.test(value) ? value : `https://${value}`, value) : undefined];

function leadFacts({ business, lead, creator, manager }) {
  const { label = 'Products', otherLabel = 'Others' } = business.catalogSettings || {};
  const [priority, color, fill] = PRIORITY[lead.priority] || PRIORITY.warm;
  return [
    ['Lead type', lead.type === 'catalog' ? label : otherLabel],
    ['Priority', priority, `<span style="display:inline-block;padding:1px 9px;border-radius:9px;background:${fill};color:${color};font-size:12px;font-weight:bold">${priority}</span>`],
    ['Source', lead.source],
    ['Expected close', longDate(lead.expectedCloseDate)],
    ['Follow-up note', lead.followUpNote],
    ['Created by', withRole(creator)],
    ['Assigned to', lead.assignedTo ? withRole(lead.assignedTo) : 'Nobody yet'],
    ['Operational Manager', manager],
  ];
}

function customerFacts(customer) {
  const { companyName, tradeName, legalName, phone: mobile } = customer;
  const company = companyName || tradeName || legalName;
  return [
    ['Company', company],
    ['Legal name', legalName !== company ? legalName : ''],
    ['Contact person', [customer.contactName, customer.designation].filter(Boolean).join(', ')],
    phone('Mobile', mobile || ''),
    phone('Alternate number', customer.altPhone || ''),
    phone('WhatsApp', customer.whatsapp !== mobile ? customer.whatsapp || '' : ''),
    ...(customer.phones || []).map((item) => phone(item.label || 'Other number', item.number)),
    ['Email', customer.email, customer.email && link(`mailto:${customer.email}`, customer.email)],
    ['GST number', customer.gstin],
    ['Address', addressLines(customer.address).join('\n')],
    website(customer.website || ''),
    ['Industry', customer.industry],
  ];
}

// One quote line: its name, its amount, and in small print how that amount came about.
function quoteLine(item) {
  const onRequest = item.listPrice === null && item.kind !== 'custom' && !Number(item.price);
  const unit = item.qtyLabel ? ` ${Number(item.qty) === 1 ? item.qtyLabel.replace(/s$/, '') : item.qtyLabel}` : '';
  return {
    name: item.productName ? `${item.productName} — ${item.name}` : item.name,
    amount: onRequest ? 'On request' : rupees(lineAmount(item)),
    notes: [
      [
        `${Number(item.qty).toLocaleString('en-IN')}${unit}${onRequest ? '' : ` × ${unitPriceText(item)}`}${priceNegotiated(item) ? ` (card ${rupees(item.listPrice)})` : ''}`,
        lineDiscount(item) > 0 && `${discountText(item.discountKind, item.discount)} off`,
        item.setupFee > 0 && `${item.setupLabel || 'One-time cost'} ${rupees(item.setupFee)}`,
      ].filter(Boolean).join(' · '),
      ...(item.rates || []).filter(rateNegotiated).map((rate) => `${rate.label} ${lineValue(rate)} (card ${lineValue({ ...rate, value: rate.listValue })})`),
      item.note && `Note: ${item.note}`,
    ].filter(Boolean),
  };
}
function quoteTotals({ quote, discount }) {
  const less = `${discount?.label || 'Discount'}${discount?.kind === 'percent' ? ` (${round2(discount.value)}%)` : ''}`;
  const before = [
    ['Subtotal', rupees(quote.subtotal)],
    quote.oneTime > 0 && ['One-time costs', rupees(quote.oneTime)],
    quote.extraDiscount > 0 && [less, `− ${rupees(quote.extraDiscount)}`],
    quote.tax > 0 && [`GST (${quote.gstRate}%)`, rupees(quote.tax)],
  ].filter(Boolean);
  return [...(before.length > 1 ? before : []), ['Total', rupees(quote.total)]];
}

/**
 * The email about a new lead: { subject, text, draw }, draw({ logo, footer }) being its HTML. lead: with its
 * customer and owner filled in; creator: who made it; manager: the name of the Operational Manager, or '';
 * address: where the button goes.
 */
export function newLeadEmail({ business, lead, creator, manager, address }) {
  const customer = lead.customer || {};
  const company = customer.companyName || customer.tradeName || customer.legalName || customer.contactName || '';
  const owner = lead.assignedTo;
  const sameOwner = owner && String(owner._id) === String(creator._id);
  const facts = (list) => list.filter(([, value]) => value);
  const note = lead.activities?.find((item) => item.type === 'note')?.text;
  const email = {
    accent: HEX.test(quotationSettingsOf(business).accent) ? quotationSettingsOf(business).accent : '#c2410c',
    business: business.name,
    number: leadNumber(lead),
    title: lead.title,
    customer: [company, customer.contactName].filter((name, index, all) => name && all.indexOf(name) === index).join(' · '),
    made: `${withRole(creator)} created this lead on ${longDateTime(lead.createdAt)}.${sameOwner ? '' : owner ? ` It is assigned to ${withRole(owner)}.` : ' It is not assigned to anyone yet.'}`,
    waiting: lead.discountApproval?.status === 'pending' ? 'This lead has a discount that waits for approval. Open the lead to approve or reject it.' : '',
    strip: [
      ['Value', lead.value ? rupees(lead.value) : 'Not set'],
      ['Stage', business.pipelineStages.find((stage) => stage.key === lead.stage)?.name || lead.stage],
      ['Next follow-up', longDateTime(lead.nextFollowUpAt) || 'Not set'],
    ],
    address,
    lead: facts(leadFacts({ business, lead, creator, manager })),
    contact: facts(customerFacts(customer)),
    lines: (lead.items || []).map(quoteLine),
    totals: lead.items?.length ? quoteTotals(lead) : [],
    writing: [['Requirement', lead.requirement], ['Internal note', note]].filter(([, text]) => text),
    why: `LeadFlow sent this email by itself, because a lead was added. The Business Admin chooses who gets it in Settings → Email. A reply goes to ${personName(creator)}.`,
  };
  const about = !company || lead.title.toLowerCase().includes(company.toLowerCase()) ? lead.title : `${company} – ${lead.title}`;
  return {
    subject: str(`New lead ${email.number}: ${about}`.replace(/\s+/g, ' '), 200),
    text: asText(email),
    draw: (extra) => asHtml(email, extra),
  };
}

// ---------- As plain text ----------

function asText(email) {
  const list = (facts) => facts.map(([name, value]) => `${name}: ${value.replace(/\n/g, ', ')}`).join('\n');
  const part = (title, body) => body && `${title.toUpperCase()}\n${body}`;
  return [
    `New lead ${email.number}\n${email.title}\n${email.customer}`,
    email.made,
    email.waiting,
    list(email.strip),
    `Open the lead: ${email.address}`,
    part('Lead details', list(email.lead)),
    part('Customer', list(email.contact)),
    part('Quote', [...email.lines.map((line) => [`${line.name}: ${line.amount}`, ...line.notes.map((text) => `  ${text}`)].join('\n')), list(email.totals)].filter(Boolean).join('\n')),
    ...email.writing.map(([title, text]) => part(title, text)),
    email.why,
  ].filter(Boolean).join('\n\n').slice(0, 20000);
}

// ---------- As HTML ----------

const INK = '#0f172a';
const TEXT = '#334155';
const MUTED = '#64748b';
const LINE = '#e2e8f0';
const font = (size, color, more = '') => `font-family:Arial,Helvetica,sans-serif;font-size:${size}px;line-height:1.5;color:${color};${more}`;
const html = (text) => withLinks(text).replace(/\n/g, '<br>');
const table = (rows, more = '') => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;${more}">${rows}</table>`;
const row = (content, style) => `<tr><td class="side" style="padding:0 32px;${style || ''}">${content}</td></tr>`;

const factRow = ([name, value, look]) => `<tr><td width="36%" valign="top" style="${font(14, MUTED, 'padding:5px 12px 5px 0')}">${escapeHtml(name)}</td>`
  + `<td valign="top" style="${font(14, INK, 'padding:5px 0;word-break:break-word')}">${look || html(value)}</td></tr>`;

const lineRow = (line) => `<tr><td valign="top" style="${font(14, INK, `padding:10px 12px 10px 0;border-bottom:1px solid ${LINE};word-break:break-word`)}"><b>${escapeHtml(line.name)}</b>`
  + `${line.notes.map((text) => `<br><span style="font-size:13px;color:${MUTED}">${escapeHtml(text)}</span>`).join('')}</td>`
  + `<td align="right" valign="top" style="${font(14, INK, `padding:10px 0;border-bottom:1px solid ${LINE};white-space:nowrap`)}">${escapeHtml(line.amount)}</td></tr>`;
const totalRow = ([name, value], index, all) => {
  const last = index === all.length - 1;
  const style = last ? font(16, INK, 'padding:8px 0 0;font-weight:bold') : font(14, TEXT, `padding:${index ? 3 : 10}px 0 3px`);
  return `<tr><td align="right" style="${style};padding-right:16px">${escapeHtml(name)}</td><td align="right" style="${style};white-space:nowrap">${escapeHtml(value)}</td></tr>`;
};

const PHONE = `@media (max-width:480px){${[
  '.side{padding-left:18px!important;padding-right:18px!important}',
  '.cell{display:block!important;width:auto!important;padding:8px 14px!important;border-left:0!important;font-size:14px!important}',
  `.next{border-top:1px solid ${LINE}!important}`,
  '.cut{display:none!important}',
  '.what,.is{display:inline-block!important;vertical-align:top!important;line-height:20px!important}',
  '.what{width:42%!important}',
  '.is{width:58%!important}',
].join('')}}`;

function asHtml(email, { logo, footer }) {
  const { accent } = email;
  const section = (title, body) => row(`<div style="${font(12, readable(accent), 'font-weight:bold;letter-spacing:.6px;text-transform:uppercase')}">${escapeHtml(title)}</div>${body}`, 'padding-top:26px');
  // A wide logo gets smaller where a phone has no room for it beside the number.
  const name = logo
    ? `<img src="${escapeHtml(logo.url)}" width="${logo.width}" height="${logo.height}" alt="${escapeHtml(logo.name)}" style="display:block;border:0;width:100%;max-width:${logo.width}px;height:auto;${font(18, INK, 'font-weight:bold')}">`
    : escapeHtml(email.business);
  // Side by side. On a phone each has a line of its own (PHONE), so a large amount or a long stage name fits too.
  const strip = email.strip.map(([title, value], index) => `<td class="cell${index ? ' next' : ''}" width="${['32%', '29%', '39%'][index]}" valign="top" style="${font(15, INK, `padding:12px;font-weight:bold;overflow-wrap:break-word${index ? `;border-left:1px solid ${LINE}` : ''}`)}">`
    + `<span class="what" style="${font(12, MUTED, 'font-weight:normal')}">${escapeHtml(title)}</span><br class="cut"><span class="is">${html(value.replace(/ (am|pm)$/, '\u00a0$1'))}</span></td>`).join('');
  const button = `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${accent}" style="border-radius:8px;background:${accent}">`
    + `<a href="${escapeHtml(email.address)}" style="display:inline-block;padding:12px 26px;${font(15, on(accent), 'font-weight:bold;text-decoration:none')}">Open the lead</a></td></tr></table>`;

  const card = [
    `<tr><td height="4" style="height:4px;font-size:0;line-height:0;background:${accent};border-radius:12px 12px 0 0">&nbsp;</td></tr>`,
    row(table(`<tr><td valign="middle" style="${font(18, INK, 'font-weight:bold')}">${name}</td><td align="right" valign="middle" style="${font(13, MUTED, 'padding-left:12px;white-space:nowrap')}">${escapeHtml(email.number)}</td></tr>`), `padding-top:22px;padding-bottom:18px;border-bottom:1px solid ${LINE}`),
    row(`<div style="${font(12, readable(accent), 'font-weight:bold;letter-spacing:.6px;text-transform:uppercase')}">New lead</div>`
      + `<div style="${font(22, INK, 'line-height:1.3;font-weight:bold;padding-top:4px;word-break:break-word')}">${escapeHtml(email.title)}</div>`
      + `<div style="${font(15, TEXT, 'padding-top:4px;word-break:break-word')}">${escapeHtml(email.customer)}</div>`
      + `<div style="${font(14, MUTED, 'padding-top:10px')}">${escapeHtml(email.made)}</div>`, 'padding-top:24px'),
    email.waiting && row(`<div style="${font(14, '#78350f', 'padding:11px 14px;background:#fffbeb;border:1px solid #fde68a;border-radius:8px')}">${escapeHtml(email.waiting)}</div>`, 'padding-top:16px'),
    row(table(`<tr>${strip}</tr>`, `background:#f8fafc;border:1px solid ${LINE};border-radius:10px`), 'padding-top:20px'),
    row(button, 'padding-top:20px'),
    section('Lead details', table(email.lead.map(factRow).join(''), 'margin-top:6px')),
    section('Customer', table(email.contact.map(factRow).join(''), 'margin-top:6px')),
    email.lines.length > 0 && section('Quote', table(email.lines.map(lineRow).join('') + email.totals.map(totalRow).join(''))),
    ...email.writing.map(([title, text]) => section(title, `<div style="${font(14, INK, 'padding-top:8px;word-break:break-word')}">${html(text)}</div>`)),
    row(`<div style="${font(12, MUTED, `padding-top:16px;border-top:1px solid ${LINE}`)}">${escapeHtml(email.why)}${footer ? `<br><br>${html(footer)}` : ''}</div>`, 'padding-top:30px;padding-bottom:26px'),
  ].filter(Boolean).join('');

  const preview = [email.strip[0][1], email.strip[1][1], email.customer].filter(Boolean).join(' · '); // beside the subject in an inbox
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">`
    + `<title>New lead ${escapeHtml(email.number)}</title><style>${PHONE}</style></head>`
    + `<body style="margin:0;padding:0;background:#f1f5f9"><div style="display:none;max-height:0;overflow:hidden;font-size:1px;color:#f1f5f9">${escapeHtml(preview)}</div>`
    + table(`<tr><td align="center" style="padding:24px 12px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:separate;background:#ffffff;border:1px solid ${LINE};border-radius:12px;text-align:left">${card}</table></td></tr>`, 'background:#f1f5f9')
    + '</body></html>';
}
