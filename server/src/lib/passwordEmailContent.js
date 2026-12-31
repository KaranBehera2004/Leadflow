import { ACCENT_COLORS } from '../config/defaults.js';
import { escapeHtml } from './email.js';

// The email with the link of "Forgot password?" (lib/passwordReset.js sends it): what it says and how it looks. It
// follows the one of the WhatsApp app: a dark top with the logo, a white card, one button. Mail apps know only a part
// of HTML, so the layout is tables, every element carries its own style, and nothing comes from elsewhere except the
// logo, which is on JustConnect's own website. The same words also go as plain text.

const NAVY = '#001434';
const INK = '#0b1f3a';
const TEXT = '#4a5b76';
const FAINT = '#6b7a93';
const LINE = '#e2e8f1';
const PAGE = '#f4f6fa';
const FONT = "'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const LOGO = 'https://www.justconnect.biz/logo-dark.png'; // white letters, 1323 × 216

const paragraph = (text, more = '') => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${TEXT};${more}">${escapeHtml(text)}</p>`;
const table = (rows, more = '') => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="${more}">${rows}</table>`;

/**
 * { subject, htmlContent, textContent }. brand: the app's name; accent: its colour, by name; link: where the button
 * goes; until: when the link ends, in words. test: from Platform settings, to see how it looks and that it arrives.
 */
export function passwordEmail({ brand, accent, name, email, link, minutes, until, test = false }) {
  const says = test ? {
    subject: `Test: set a new password for ${brand}`,
    preview: 'This is how the email of “Forgot password?” looks.',
    badge: 'Test email',
    line: 'This is how the email of “Forgot password?” looks. The button in this test only opens the sign-in page.',
    after: [`In a real one the link works once and ends in ${minutes} minutes.`],
    why: `You get this email because you sent yourself a test from Platform settings in ${brand}.`,
  } : {
    subject: `Set a new password for ${brand}`,
    preview: `The link works once and ends in ${minutes} minutes.`,
    badge: 'New password',
    line: `Someone asked for a new password for ${email} on ${brand}. If it was you, press the button and choose one.`,
    after: [`The link works once and ends in ${minutes} minutes, at ${until} (India time).`, 'If it was not you, ignore this email. Your password stays the same.'],
    why: `You get this email because a new password was asked for on the ${brand} sign-in page.`,
  };
  const title = 'Set a new password';
  const press = 'Choose a new password';
  const hello = `Hello ${name},`;
  const color = ACCENT_COLORS[accent] || ACCENT_COLORS.ember;
  const address = escapeHtml(link);

  const top = `<tr><td style="background:${NAVY};border-radius:14px 14px 0 0;padding:20px 28px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>`
    + `<td valign="middle"><img src="${LOGO}" width="168" height="27" alt="JustConnect" style="display:block;border:0;width:168px;height:27px;color:#ffffff;font-family:${FONT};font-size:19px;font-weight:bold"></td>`
    + `<td valign="middle" style="padding-left:14px"><span style="display:inline-block;padding:4px 10px;border:1px solid #42557c;border-radius:7px;font-family:${FONT};font-size:12.5px;line-height:1.3;font-weight:bold;color:#ffffff;white-space:nowrap">${escapeHtml(brand)}</span></td>`
    + '</tr></table></td></tr>';
  const button = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 22px"><tr><td align="center" bgcolor="${color}" style="background:${color};border-radius:9px">`
    + `<a href="${address}" target="_blank" style="display:inline-block;padding:13px 28px;font-family:${FONT};font-size:15px;line-height:1.2;font-weight:bold;color:#ffffff;text-decoration:none">${press}</a></td></tr></table>`;
  const copy = `<p style="margin:20px 0 0;padding-top:16px;border-top:1px solid ${LINE};font-size:12.5px;line-height:1.55;color:${FAINT}">Button not working? Copy this address into your browser:<br>`
    + `<a href="${address}" style="color:${color};word-break:break-all">${address}</a></p>`;
  const card = `<tr><td style="background:#ffffff;border:1px solid ${LINE};border-top:0;border-radius:0 0 14px 14px;padding:30px 28px 28px;font-family:${FONT}">`
    + `<span style="display:inline-block;padding:5px 12px;border-radius:20px;background:#e8f0fc;color:#1f4e96;font-size:12.5px;line-height:1.3;font-weight:bold">${says.badge}</span>`
    + `<h1 style="margin:14px 0 12px;font-size:23px;line-height:1.3;font-weight:bold;color:${INK}">${title}</h1>`
    + paragraph(hello) + paragraph(says.line, 'word-break:break-word;margin-bottom:0;') + button
    + says.after.map((text) => paragraph(text, 'margin-bottom:8px;')).join('') + copy + '</td></tr>';
  const foot = `<tr><td style="padding:18px 28px 0;font-family:${FONT};font-size:12.5px;line-height:1.6;color:${FAINT}">${escapeHtml(says.why)}<br>A product by Impactvibes Pvt Ltd.</td></tr>`;

  return {
    subject: says.subject,
    htmlContent: '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light">'
      + `<title>${escapeHtml(says.subject)}</title></head><body style="margin:0;padding:0;background:${PAGE};-webkit-text-size-adjust:100%">`
      + `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${PAGE}">${escapeHtml(says.preview)}</div>`
      + table(`<tr><td align="center" style="padding:28px 12px 36px">${table(top + card + foot, 'max-width:560px;text-align:left;border-collapse:separate')}</td></tr>`, `background:${PAGE}`)
      + '</body></html>',
    textContent: [title, hello, says.line, `${press}:\n${link}`, ...says.after, says.why].join('\n\n'),
  };
}
