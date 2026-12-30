import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { HEX, INK, on, readable, tint } from './colors.js';
import { discountText, lineAmount, lineDiscount, rateMoney, round2, rupees } from './quote.js';
import { addressLines, longDate, rupeesInWords } from './words.js';

// Draws a quotation as a PDF (pdfkit, Inter font so ₹ prints) from a content object
// (lib/quotation.js quotationContent) and the business's design (Business.quotationSettings).
// Ten layouts (STYLES), all flat colours, each with its own top, party block, table head and total:
// modern, classic, minimal, banner, corporate, elegant, stripe, boxed, letterhead and soft.
// Every page gets the footer; drafts get a watermark across each page so they can't pass for an
// approved quotation.

const FONTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../assets/fonts');
const F = { regular: 'Inter', semi: 'Inter-SemiBold', bold: 'Inter-Bold' };
const DARK = '#1e293b'; // corporate: the header block, table head and total
const TEXT = '#334155';
const MUTED = '#64748b';
const LINE = '#e2e8f0';
const GREY = '#f1f5f9';

// a: the business's colour as a fill; t: the same colour for text on white (deepened when too light).
// header: split | block | centered | letterhead | panel. meta 'strip': the numbers in a row below.
// bank: the "Bank information" box — filled, outlined (line), with a bar down its left (edge), or only between two rules.
const STYLES = {
  modern: (a, t) => ({ header: 'split', band: a, title: t, titleUpper: true, headerRule: [a, 1.4], head: a, headText: on(a), zebra: tint(a, 0.94), total: a, totalText: on(a), label: t, bank: { fill: tint(a, 0.94) } }),
  classic: (a, t) => ({ header: 'split', title: t, headerRule: [a, 1.4], head: GREY, headText: INK, grid: true, total: GREY, totalText: INK, label: INK, bank: { line: '#cbd5e1' } }),
  minimal: (a, t) => ({ header: 'split', title: INK, headerRule: ['#cbd5e1', 0.6], head: null, headText: MUTED, total: null, totalText: t, label: MUTED, bank: { rules: '#cbd5e1' } }),
  banner: (a, t) => ({ header: 'block', block: a, blockText: on(a), band: a, titleUpper: true, head: a, headText: on(a), zebra: tint(a, 0.94), total: a, totalText: on(a), label: t, bank: { fill: tint(a, 0.94) } }),
  corporate: (a, t) => ({ header: 'block', block: DARK, edge: a, blockText: '#ffffff', band: DARK, titleUpper: true, head: DARK, headText: '#ffffff', zebra: '#f8fafc', total: DARK, totalText: '#ffffff', label: t, bank: { fill: '#f8fafc', edge: a } }),
  elegant: (a, t) => ({ header: 'centered', title: t, titleUpper: true, head: null, headText: t, headRules: t, total: null, totalText: t, totalDouble: true, label: t, bank: { rules: t } }),
  stripe: (a, t) => ({ header: 'split', stripe: a, title: t, headerRule: [LINE, 0.8], head: tint(a, 0.86), headText: INK, total: tint(a, 0.86), totalText: INK, label: t, bank: { fill: tint(a, 0.94) } }),
  boxed: (a, t) => ({ header: 'split', meta: 'strip', strip: tint(a, 0.92), title: t, party: 'boxed', box: tint(a, 0.96), boxLine: tint(a, 0.8), head: tint(a, 0.88), headText: INK, headRadius: 4, total: null, totalOutline: a, totalText: t, label: t, bank: { fill: tint(a, 0.96), line: tint(a, 0.8), radius: 6 } }),
  letterhead: (a, t) => ({ header: 'letterhead', title: INK, headerRule: [a, 2.6], strip: GREY, head: GREY, headText: INK, total: null, totalText: t, label: MUTED, bank: { fill: GREY, radius: 5 } }),
  soft: (a, t) => ({ header: 'panel', panel: tint(a, 0.93), title: t, head: tint(a, 0.86), headText: INK, headRadius: 5, zebra: tint(a, 0.96), total: a, totalText: on(a), totalRadius: 6, label: t, bank: { fill: tint(a, 0.93), radius: 10 } }),
};

const sameState = (a, b) => Boolean(a) && Boolean(b) && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/** The GST lines under the subtotal: CGST + SGST inside one state (when chosen), IGST across states, else plain GST. */
function taxRows(content, design) {
  const quote = content.quote;
  if (!quote?.tax) return [];
  const rate = quote.gstRate;
  const from = content.business.address?.state;
  const to = content.customer.address?.state;
  if (design.splitGst && sameState(from, to)) {
    const half = round2(quote.tax / 2);
    return [[`CGST @ ${rate / 2}%`, half], [`SGST @ ${rate / 2}%`, round2(quote.tax - half)]];
  }
  if (from && to) return [[`IGST @ ${rate}%`, quote.tax]];
  return [[`GST @ ${rate}%`, quote.tax]];
}

/**
 * The PDF as a Buffer. design: the business's quotation settings (filled in); assets: { logo,
 * signature, stamp } image Buffers; watermark: { word, line } across each page, or null.
 */
export function renderQuotationPdf({ content, design, assets = {}, watermark = null }) {
  const accent = HEX.test(design.accent) ? design.accent : '#c2410c';
  const style = (STYLES[design.template] || STYLES.modern)(accent, readable(accent));
  const compact = design.density === 'compact';
  const base = compact ? 8.6 : 9.3;
  const small = base - 1.3;
  const padY = compact ? 4 : 6;
  const margin = 40;
  const footerSpace = 30;
  const doc = new PDFDocument({
    size: design.paper === 'LETTER' ? 'LETTER' : 'A4',
    margins: { top: margin, bottom: margin + footerSpace, left: margin, right: margin },
    bufferPages: true,
    info: {
      Title: `${design.title} ${content.numberText}`,
      Author: content.business.legalName || content.business.name,
      Subject: content.subject,
      Creator: 'LeadFlow',
    },
  });
  doc.registerFont(F.regular, path.join(FONTS, 'Inter-Regular.ttf'));
  doc.registerFont(F.semi, path.join(FONTS, 'Inter-SemiBold.ttf'));
  doc.registerFont(F.bold, path.join(FONTS, 'Inter-Bold.ttf'));
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  const finished = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const W = doc.page.width;
  const H = doc.page.height;
  const L = margin;
  const R = W - margin;
  const CW = R - L;
  const limit = () => H - margin - footerSpace;
  let y = margin;

  const measure = (text, { font = F.regular, size = base, width = CW, lineGap = 1.6, spacing = 0 } = {}) => {
    doc.font(font).fontSize(size);
    return doc.heightOfString(String(text ?? ''), { width, lineGap, characterSpacing: spacing });
  };
  const write = (text, x, top, { font = F.regular, size = base, color = TEXT, width = CW, align = 'left', lineGap = 1.6, spacing = 0, opacity = 1 } = {}) => {
    doc.font(font).fontSize(size).fillColor(color).fillOpacity(opacity);
    doc.text(String(text ?? ''), x, top, { width, align, lineGap, characterSpacing: spacing, lineBreak: true });
    if (opacity !== 1) doc.fillOpacity(1);
    return measure(text, { font, size, width, lineGap, spacing });
  };
  const label = (text, x, top, width = CW) => write(String(text).toUpperCase(), x, top, { font: F.semi, size: small - 0.4, color: style.label, width, spacing: 0.7 });
  const rule = (top, color = LINE, weight = 0.6, from = L, to = R) => {
    doc.moveTo(from, top).lineTo(to, top).lineWidth(weight).strokeColor(color).stroke();
  };
  // A column of lines, measured before it is drawn (a filled header is painted under its text).
  // Each line: { text, font, size, color, opacity, spacing, after }.
  const stackHeight = (lines, width) => lines.reduce((sum, line) => sum + measure(line.text, { ...line, width }) + (line.after || 0), 0);
  const drawStack = (lines, x, top, width, align = 'left') => lines.reduce((at, line) => at + write(line.text, x, at, { ...line, width, align }) + (line.after || 0), top) - top;

  const decoratePage = () => {
    if (style.band) doc.rect(0, 0, W, 7).fill(style.band);
    if (style.stripe) doc.rect(0, 0, 10, H).fill(style.stripe);
  };
  const newPage = () => {
    doc.addPage();
    decoratePage();
    y = margin;
    const heading = `${design.title} ${content.numberText}`;
    write(`${heading} (continued)`, L, y, { size: small, color: MUTED, width: CW / 2 });
    write(content.business.legalName || content.business.name, L + CW / 2, y, { size: small, color: MUTED, width: CW / 2, align: 'right' });
    y += 16;
    rule(y);
    y += 12;
  };
  /** Room for a block of this height, or a new page. */
  const ensure = (height) => {
    if (y + height > limit()) newPage();
  };

  decoratePage();

  // ---------- The pieces of the top: logo, the business, the title and its numbers ----------
  const logo = assets.logo ? doc.openImage(assets.logo) : null;
  const logoMaxH = { small: 34, medium: 50, large: 68 }[design.logoSize] || 50;
  const logoBox = (maxW) => {
    if (!logo) return null;
    const scale = Math.min(maxW / logo.width, logoMaxH / logo.height);
    return { width: logo.width * scale, height: logo.height * scale };
  };
  const drawLogo = (box, x, top) => doc.image(logo, x, top, { width: box.width, height: box.height });

  const business = content.business;
  const contact = [business.phone, business.email, business.website].filter(Boolean).join('   ·   ');
  const businessLines = ({ color = null, opacity = 1, withName = design.showBusinessName || !logo } = {}) => [
    withName && { text: business.name, font: F.bold, size: 14, color: color || INK, after: 2 },
    business.legalName && business.legalName !== business.name && { text: business.legalName, size: small, color: color || MUTED, opacity, after: 2 },
    ...(design.showAddress ? addressLines(business.address).map((line) => ({ text: line, size: small, color: color || TEXT, opacity })) : []),
    design.showContact && contact && { text: contact, size: small, color: color || TEXT, opacity },
    design.showGstin && business.gstin && { text: `GSTIN  ${business.gstin}`, font: F.semi, size: small, color: color || INK },
  ].filter(Boolean);

  const titleText = style.titleUpper ? design.title.toUpperCase() : design.title;
  const titleSpacing = style.titleUpper ? 1.2 : 0;
  const numberLabel = design.title.length <= 14 ? `${design.title} no.` : 'Number';
  const meta = [[numberLabel, content.numberText], ['Date', longDate(content.date)], ['Valid till', longDate(content.validUntil)], ['Prepared by', content.preparedBy]].filter(([, value]) => value);
  // The numbers as rows, the name on the left and the value on the right. Its height; dry: only measured.
  const metaColumn = (x, top, width, { name = MUTED, value = INK, opacity = 1 } = {}, dry = false) => {
    let at = top;
    for (const [title, text] of meta) {
      const height = measure(text, { font: F.semi, size: small + 0.4, width: width * 0.55 });
      if (!dry) {
        write(title, x, at, { size: small, color: name, width: width * 0.45, opacity });
        write(text, x + width * 0.45, at, { font: F.semi, size: small + 0.4, color: value, width: width * 0.55, align: 'right' });
      }
      at += Math.max(height, 12) + 3;
    }
    return at - top;
  };
  // Names above their values, side by side: [[name, value]], and a width for each. Its height; dry: only measured.
  const cells = (items, x, top, widths, { gap = 12, align = 'left' } = {}, dry = false) => {
    const nameH = measure('X', { font: F.semi, size: small - 0.4 });
    let at = x;
    let valueH = 0;
    items.forEach(([name, text], index) => {
      const width = widths[index];
      valueH = Math.max(valueH, measure(text, { font: F.semi, size: base, width }));
      if (!dry) {
        write(name.toUpperCase(), at, top, { font: F.semi, size: small - 0.4, color: MUTED, width, align, spacing: 0.6 });
        write(text, at, top + nameH + 3, { font: F.semi, size: base, color: INK, width, align });
      }
      at += width + gap;
    });
    return nameH + 3 + valueH;
  };
  // The numbers side by side across the page: on a tinted strip, or between hairlines.
  const metaStrip = (top, { fill = null, align = 'left', lines = false } = {}) => {
    const inset = fill ? 12 : 0;
    const pad = fill ? 9 : 8;
    const gap = 12;
    const widths = meta.map(() => (CW - inset * 2 - gap * (meta.length - 1)) / meta.length);
    const height = pad * 2 + cells(meta, 0, 0, widths, { gap }, true);
    if (fill) doc.roundedRect(L, top, CW, height, 5).fill(fill);
    if (lines) {
      rule(top, LINE, 0.6);
      rule(top + height, LINE, 0.6);
    }
    cells(meta, L + inset, top + pad, widths, { gap, align });
    return height;
  };

  // ---------- The top of the first page, as the layout lays it out ----------
  const header = {
    // Logo and business on the left; the title and its numbers on the right (or the numbers in a strip below).
    split: () => {
      const leftW = CW * 0.56;
      const rightW = CW * 0.4;
      const rightX = R - rightW;
      const top = y + (style.band ? 4 : 0);
      let left = top;
      const box = logoBox(leftW * 0.75);
      if (box) {
        drawLogo(box, L, left);
        left += box.height + 10;
      }
      left += drawStack(businessLines(), L, left, leftW);
      let right = top + write(titleText, rightX, top, { font: F.bold, size: 22, color: style.title, width: rightW, align: 'right', spacing: titleSpacing }) + 8;
      if (style.meta !== 'strip') right += metaColumn(rightX, right, rightW);
      y = Math.max(left, right) + 10;
      if (style.meta === 'strip') {
        y += metaStrip(y, { fill: style.strip }) + 16;
      } else {
        rule(y, ...style.headerRule);
        y += 14;
      }
    },
    // A block of colour across the top: the logo on a white tile, the business, the title and numbers.
    block: () => {
      const padTop = 32;
      const padBottom = 22;
      const tile = 7;
      const leftW = CW * 0.56;
      const rightW = CW * 0.4;
      const rightX = R - rightW;
      const color = style.blockText;
      const box = logoBox(leftW * 0.6);
      const lines = businessLines({ color, opacity: 0.82 });
      const leftH = (box ? box.height + tile * 2 + 12 : 0) + stackHeight(lines, leftW);
      const titleH = measure(titleText, { font: F.bold, size: 22, width: rightW, spacing: titleSpacing });
      const rightH = titleH + 8 + metaColumn(rightX, 0, rightW, {}, true);
      const height = padTop + Math.max(leftH, rightH) + padBottom;
      doc.rect(0, 0, W, height).fill(style.block);
      if (style.edge) doc.rect(0, height, W, 4).fill(style.edge);
      let left = padTop;
      if (box) {
        doc.roundedRect(L, left, box.width + tile * 2, box.height + tile * 2, 6).fill('#ffffff');
        drawLogo(box, L + tile, left + tile);
        left += box.height + tile * 2 + 12;
      }
      drawStack(lines, L, left, leftW);
      write(titleText, rightX, padTop, { font: F.bold, size: 22, color, width: rightW, align: 'right', spacing: titleSpacing });
      metaColumn(rightX, padTop + titleH + 8, rightW, { name: color, value: color, opacity: 0.75 });
      y = height + (style.edge ? 4 : 0) + 22;
    },
    // Everything centred: the logo, the business, the title between two rules, the numbers in a row.
    centered: () => {
      let top = y;
      const box = logoBox(CW * 0.4);
      if (box) {
        drawLogo(box, L + (CW - box.width) / 2, top);
        top += box.height + 10;
      }
      top += drawStack(businessLines(), L, top, CW, 'center') + 12;
      doc.font(F.bold).fontSize(18);
      const titleW = doc.widthOfString(titleText, { characterSpacing: 3 });
      const titleH = write(titleText, L, top, { font: F.bold, size: 18, color: style.title, width: CW, align: 'center', spacing: 3 });
      const side = (CW - titleW) / 2 - 16;
      if (side > 24) {
        rule(top + titleH / 2 - 1, style.title, 0.8, L, L + side);
        rule(top + titleH / 2 - 1, style.title, 0.8, R - side, R);
      }
      top += titleH + 12;
      top += metaStrip(top, { align: 'center', lines: true });
      y = top + 18;
    },
    // A letterhead: the logo (or the name) on the left, the business on the right, a thick rule; then a
    // large title and the numbers on a grey strip.
    letterhead: () => {
      const top = y;
      const halfW = CW * 0.5;
      const box = logoBox(halfW * 0.8);
      let leftH;
      if (box) {
        drawLogo(box, L, top);
        leftH = box.height;
      } else {
        leftH = write(business.name, L, top, { font: F.bold, size: 18, color: INK, width: halfW });
      }
      const rightH = drawStack(businessLines({ withName: Boolean(box) && design.showBusinessName }), L + halfW, top, halfW, 'right');
      y = top + Math.max(leftH, rightH) + 10;
      rule(y, ...style.headerRule);
      y += 18;
      y += write(titleText, L, y, { font: F.bold, size: 26, color: style.title, width: CW }) + 8;
      y += metaStrip(y, { fill: style.strip }) + 16;
    },
    // A pale panel with the business on the left and the title and numbers on the right.
    panel: () => {
      const pad = 16;
      const top = y;
      const leftW = CW * 0.54 - pad;
      const rightW = CW * 0.4 - pad;
      const rightX = R - pad - rightW;
      const box = logoBox(leftW * 0.75);
      const lines = businessLines();
      const leftH = (box ? box.height + 10 : 0) + stackHeight(lines, leftW);
      const titleH = measure(titleText, { font: F.bold, size: 22, width: rightW, spacing: titleSpacing });
      const rightH = titleH + 8 + metaColumn(rightX, 0, rightW, {}, true) - 3;
      const height = pad * 2 + Math.max(leftH, rightH);
      doc.roundedRect(L, top, CW, height, 10).fill(style.panel);
      let left = top + pad;
      if (box) {
        drawLogo(box, L + pad, left);
        left += box.height + 10;
      }
      drawStack(lines, L + pad, left, leftW);
      write(titleText, rightX, top + pad, { font: F.bold, size: 22, color: style.title, width: rightW, align: 'right', spacing: titleSpacing });
      metaColumn(rightX, top + pad + titleH + 8, rightW);
      y = top + height + 18;
    },
  };
  (header[style.header] || header.split)();

  // ---------- Who it's for, and what it's about ----------
  const customer = content.customer;
  const labelLine = (text, after = 4) => ({ text: String(text).toUpperCase(), font: F.semi, size: small - 0.4, color: style.label, spacing: 0.7, after });
  const reach = [customer.phone, customer.email].filter(Boolean).join('   ·   ');
  const partyLines = [
    labelLine(design.customerHeading || 'Quotation for'),
    { text: customer.legalName || customer.name, font: F.bold, size: base + 1.6, color: INK, after: 2 },
    customer.tradeName && customer.tradeName !== (customer.legalName || customer.name) && { text: `Trade name: ${customer.tradeName}`, size: small, color: MUTED },
    design.showAttention && customer.contactName && { text: `Kind attention: ${customer.contactName}${customer.designation ? `, ${customer.designation}` : ''}`, size: small, color: TEXT },
    ...addressLines(customer.address).map((line) => ({ text: line, size: small })),
    reach && { text: reach, size: small },
    design.showCustomerGstin && customer.gstin && { text: `GSTIN  ${customer.gstin}`, font: F.semi, size: small, color: INK },
  ].filter(Boolean);
  const sideLines = [
    ...(design.showSubject && content.subject ? [labelLine('Subject'), { text: content.subject, font: F.semi, size: base, color: INK, after: 8 }] : []),
    ...(customer.address?.state ? [labelLine('Place of supply'), { text: customer.address.state, size: base, color: INK, after: 8 }] : []),
  ];
  if (style.party === 'boxed') {
    // Two tinted boxes of one height: the customer, and the subject with the place of supply.
    const pad = 12;
    const partyW = sideLines.length ? CW * 0.58 : CW;
    const sideX = L + partyW + CW * 0.03;
    const sideW = R - sideX;
    const height = pad * 2 + Math.max(stackHeight(partyLines, partyW - pad * 2), sideLines.length ? stackHeight(sideLines, sideW - pad * 2) - 8 : 0);
    for (const [x, width, lines] of [[L, partyW, partyLines], [sideX, sideW, sideLines]]) {
      if (!lines.length) continue;
      doc.lineWidth(0.8).roundedRect(x, y, width, height, 6).fillAndStroke(style.box, style.boxLine);
      drawStack(lines, x + pad, y + pad, width - pad * 2);
    }
    y += height + 16;
  } else {
    const party = drawStack(partyLines, L, y, CW * 0.56);
    const side = drawStack(sideLines, L + CW * 0.62, y, CW * 0.38);
    y += Math.max(party, side) + 10;
  }

  // ---------- Introduction ----------
  if (content.intro) {
    for (const paragraph of content.intro.split(/\n\s*\n/)) {
      const height = measure(paragraph, { width: CW });
      ensure(height);
      write(paragraph, L, y, { width: CW });
      y += height + 5;
    }
    y += 5;
  }

  // ---------- Lines ----------
  const columns = design.columns || {};
  const gstRate = content.quote?.gstRate ?? 18;
  if (content.items.length) {
    const cols = [{ key: 'no', label: '#', width: 22, align: 'left' }, { key: 'desc', label: 'Description', width: 0, align: 'left' }];
    if (columns.hsn) cols.push({ key: 'hsn', label: 'HSN/SAC', width: 56, align: 'left' });
    if (columns.qty) cols.push({ key: 'qty', label: 'Qty', width: 54, align: 'right' });
    if (columns.rate) cols.push({ key: 'rate', label: 'Rate', width: 72, align: 'right' });
    // Shown whenever a line has a negotiated discount, so the amounts add up for the customer.
    if (content.items.some((item) => lineDiscount(item) > 0)) cols.push({ key: 'disc', label: 'Discount', width: 58, align: 'right' });
    if (columns.tax) cols.push({ key: 'tax', label: 'GST', width: 38, align: 'right' });
    if (columns.amount) cols.push({ key: 'amount', label: 'Amount', width: 80, align: 'right' });
    cols[1].width = CW - cols.reduce((sum, col) => sum + col.width, 0);
    let x = L;
    for (const col of cols) {
      col.x = x;
      x += col.width;
    }
    const padX = 6;
    const headH = compact ? 18 : 21;

    const drawHead = () => {
      if (style.head && style.headRadius) doc.roundedRect(L, y, CW, headH, style.headRadius).fill(style.head);
      else if (style.head) doc.rect(L, y, CW, headH).fill(style.head);
      if (style.headRules) rule(y, style.headRules, 0.8);
      for (const col of cols) {
        write(col.label, col.x + padX, y + (headH - small) / 2 - 1, { font: F.semi, size: small, color: style.headText, width: col.width - padX * 2, align: col.align, lineGap: 0 });
      }
      if (!style.head) rule(y + headH, style.headRules || INK, 0.8);
      if (style.grid) doc.rect(L, y, CW, headH).lineWidth(0.6).strokeColor('#cbd5e1').stroke();
      y += headH;
    };

    // Each row: its cells' text, measured to the tallest.
    const rows = [];
    content.items.forEach((item, index) => {
      const onRequest = item.listPrice === null && !Number(item.price);
      const qtyLabel = item.qtyLabel ? ` ${Number(item.qty) === 1 ? item.qtyLabel.replace(/s$/, '') : item.qtyLabel}` : '';
      rows.push({
        no: String(index + 1),
        title: item.productName ? `${item.productName} — ${item.name}` : item.name,
        sub: [item.kind === 'addon' ? 'Add-on' : item.caption, item.unit && `per ${item.unit}`].filter(Boolean).join('  ·  '),
        details: design.showItemDetails ? item.details || [] : [],
        note: item.note,
        hsn: design.hsnCode || '—',
        qty: `${Number(item.qty).toLocaleString('en-IN')}${qtyLabel}`,
        rate: onRequest ? 'On request' : rateMoney(item.price),
        disc: lineDiscount(item) > 0 ? discountText(item.discountKind, item.discount) : '—',
        tax: item.gst ? `${gstRate}%` : '—',
        amount: onRequest ? '—' : rupees(lineAmount(item)),
      });
      if (item.setupFee > 0) {
        rows.push({
          no: '', title: `${item.setupLabel || 'One-time cost'} — ${item.productName || item.name}`, sub: '', details: [], note: '', hsn: design.hsnCode || '—',
          qty: '1', rate: rupees(item.setupFee), disc: '—', tax: item.gst ? `${gstRate}%` : '—', amount: rupees(item.setupFee), setup: true,
        });
      }
    });

    const descW = cols[1].width - padX * 2;
    const rowHeight = (row) => {
      let height = measure(row.title, { font: row.setup ? F.regular : F.semi, size: base, width: descW });
      if (row.sub) height += measure(row.sub, { size: small, width: descW }) + 1;
      for (const detail of row.details) height += measure(`•  ${detail}`, { size: small, width: descW - 6 }) + 0.5;
      if (row.note) height += measure(`Note: ${row.note}`, { size: small, width: descW }) + 1;
      for (const col of cols.filter((item) => !['no', 'desc'].includes(item.key))) {
        height = Math.max(height, measure(row[col.key], { size: base, width: col.width - padX * 2 }));
      }
      return height + padY * 2;
    };

    ensure(headH + 40);
    drawHead();
    rows.forEach((row, index) => {
      const height = rowHeight(row);
      if (y + height > limit()) {
        newPage();
        drawHead();
      }
      if (style.zebra && index % 2 === 1) doc.rect(L, y, CW, height).fill(style.zebra);
      let cell = y + padY;
      const descX = cols[1].x + padX;
      write(row.no, cols[0].x + padX, cell, { size: base, color: MUTED, width: cols[0].width - padX });
      cell += write(row.title, descX, cell, { font: row.setup ? F.regular : F.semi, size: base, color: row.setup ? TEXT : INK, width: descW });
      if (row.sub) cell += write(row.sub, descX, cell + 1, { size: small, color: MUTED, width: descW }) + 1;
      for (const detail of row.details) cell += write(`•  ${detail}`, descX + 4, cell + 0.5, { size: small, color: TEXT, width: descW - 6 }) + 0.5;
      if (row.note) write(`Note: ${row.note}`, descX, cell + 1, { size: small, color: MUTED, width: descW });
      for (const col of cols.filter((item) => !['no', 'desc'].includes(item.key))) {
        write(row[col.key], col.x + padX, y + padY, { font: col.key === 'amount' ? F.semi : F.regular, size: base, color: col.key === 'amount' ? INK : TEXT, width: col.width - padX * 2, align: col.align });
      }
      if (style.grid) {
        doc.rect(L, y, CW, height).lineWidth(0.6).strokeColor('#cbd5e1').stroke();
        for (const col of cols.slice(1)) doc.moveTo(col.x, y).lineTo(col.x, y + height).lineWidth(0.6).strokeColor('#cbd5e1').stroke();
      } else {
        rule(y + height, LINE, 0.6);
      }
      y += height;
    });
    y += 10;

    // ---------- Totals; the amount in words beside them ----------
    const quote = content.quote;
    const totals = [['Subtotal', quote.subtotal]];
    if (quote.oneTime > 0) totals.push(['One-time charges', quote.oneTime]);
    if (quote.extraDiscount > 0) {
      const { kind, value, label: name } = content.discount || {};
      totals.push([`${name || 'Discount'}${kind === 'percent' ? ` @ ${round2(value)}%` : ''}`, quote.extraDiscount, true]);
    }
    totals.push(...taxRows(content, design));
    const boxW = 236;
    const boxX = R - boxW;
    const lineH = compact ? 15 : 17;
    const totalH = compact ? 22 : 26;
    const asideW = CW - boxW - 24;
    const words = design.showAmountInWords ? rupeesInWords(quote.total) : '';
    const wordsH = words ? measure(words, { font: F.semi, size: base, width: asideW }) + 14 : 0;
    ensure(Math.max(totals.length * lineH + totalH + 6, wordsH));
    if (words) {
      label('Amount in words', L, y, asideW);
      write(words, L, y + 12, { font: F.semi, size: base, color: INK, width: asideW });
    }
    let row = y;
    for (const [name, amount, less] of totals) {
      write(name, boxX + 8, row + 3, { size: base, color: TEXT, width: boxW * 0.6 });
      write(less ? `− ${rupees(amount)}` : rupees(amount) || '₹0', boxX + boxW * 0.4, row + 3, { font: F.semi, size: base, color: INK, width: boxW * 0.6 - 8, align: 'right' });
      row += lineH;
    }
    row += 3;
    if (style.total && style.totalRadius) doc.roundedRect(boxX, row, boxW, totalH, style.totalRadius).fill(style.total);
    else if (style.total) doc.rect(boxX, row, boxW, totalH).fill(style.total);
    else if (style.totalOutline) doc.lineWidth(1).roundedRect(boxX + 0.5, row + 0.5, boxW - 1, totalH - 1, 4).strokeColor(style.totalOutline).stroke();
    else if (style.totalDouble) {
      rule(row, style.totalText, 0.6, boxX, R);
      rule(row + 2.2, style.totalText, 0.6, boxX, R);
      rule(row + totalH, style.totalText, 0.6, boxX, R);
    } else rule(row, INK, 0.8, boxX, R);
    write('Total', boxX + 8, row + (totalH - (base + 2)) / 2 - 1, { font: F.bold, size: base + 1.5, color: style.totalText, width: boxW * 0.5 });
    write(rupees(quote.total) || '₹0', boxX + boxW * 0.3, row + (totalH - (base + 2)) / 2 - 1, { font: F.bold, size: base + 1.5, color: style.totalText, width: boxW * 0.7 - 8, align: 'right' });
    y = Math.max(row + totalH, y + wordsH) + 16;
  } else {
    const text = `Estimated value: ${rupees(content.estimatedValue) || '₹0'} (before GST).`;
    ensure(measure(text) + 10);
    y += write(text, L, y, { font: F.semi, color: INK }) + 16;
  }

  // ---------- Notes, paragraph by paragraph so long ones run onto the next page ----------
  const textSize = small + 0.4;
  // A text as typed, line by line: [{ height, draw(x, top) }]. Lines that start with "1." or "•" hang: a second
  // row starts under their words, and the words of all of them share one edge.
  const linesOf = (text, width) => {
    const lines = String(text).split(/\r?\n/).map((line) => {
      const [, mark = '', words = line] = line.match(/^\s*(\d{1,2}[.)]|[•*-])\s+(\S.*)$/) || [];
      return { mark, words: words || ' ' };
    });
    doc.font(F.regular).fontSize(textSize);
    const hang = Math.max(...lines.map(({ mark }) => (mark ? doc.widthOfString(`${mark}  `) : 0)));
    return lines.map(({ mark, words }) => {
      const indent = mark ? hang : 0;
      const look = { size: textSize, color: TEXT, width: width - indent };
      return {
        height: measure(words, look),
        draw: (x, top) => {
          if (mark) write(mark, x, top, { ...look, width: hang });
          write(words, x + indent, top, look);
        },
      };
    });
  };
  const heightOfLines = (lines) => lines.reduce((sum, line) => sum + line.height, 0);
  const drawLines = (lines, x, top) => lines.reduce((at, line) => { line.draw(x, at); return at + line.height; }, top) - top;
  const section = (heading, text, width = CW) => {
    if (!String(text || '').trim()) return;
    const lines = linesOf(text, width);
    ensure(16 + lines[0].height);
    label(heading, L, y, width);
    y += 12;
    for (const line of lines) {
      ensure(line.height);
      line.draw(L, y);
      y += line.height + 1;
    }
    y += 9;
  };
  section('Notes', content.notes);

  // ---------- Bank information: how the customer pays, the account they pay into, and anything else about it ----------
  // Versions approved before 29 Dec 2026 have only bankDetails.
  const pays = [['Payment mode', content.payment?.mode], ['Payment terms', content.payment?.terms], ['Validity', content.payment?.validity]].filter(([, value]) => value);
  const account = content.bank || {};
  const accountRows = [
    ['Account name', account.accountName], ['Bank', account.bankName], ['Account no.', account.accountNumber], ['IFSC code', account.ifsc],
    ['Branch', account.branch], ['Account type', account.accountType], ['UPI ID', account.upi],
  ].filter(([, value]) => value);
  const otherDetails = String(content.bankDetails || '').trim();
  const bankInformation = () => {
    const look = style.bank;
    const padX = look.rules ? 0 : 12;
    const padY = compact ? 8 : 10;
    const gap = 16;
    const width = CW - padX * 2;
    // One split for the whole box, so the validity stands over the account's second column.
    const leftW = (width - gap) * 0.57;
    const rightW = width - gap - leftW;
    const payWidths = { 1: [width], 2: [leftW, rightW], 3: [(leftW - gap) * 0.36, (leftW - gap) * 0.64, rightW] }[pays.length];
    const rows = (items, x, top, rowW, dry) => items.reduce((at, [name, text]) => {
      const nameW = 68;
      const height = measure(text, { font: F.semi, size: small + 0.6, width: rowW - nameW });
      if (!dry) {
        write(name, x, at + 0.4, { size: small, color: MUTED, width: nameW });
        write(text, x + nameW, at, { font: F.semi, size: small + 0.6, color: INK, width: rowW - nameW });
      }
      return at + height + 3;
    }, top) - top - 3;
    const half = Math.ceil(accountRows.length / 2);
    const parts = [
      pays.length && ((x, top, dry) => cells(pays, x, top, payWidths, { gap }, dry)),
      accountRows.length === 1 && ((x, top, dry) => rows(accountRows, x, top, width, dry)),
      accountRows.length > 1 && ((x, top, dry) => Math.max(
        rows(accountRows.slice(0, half), x, top, leftW, dry),
        rows(accountRows.slice(half), x + leftW + gap, top, rightW, dry),
      )),
      otherDetails && ((x, top, dry) => (dry ? heightOfLines : drawLines)(linesOf(otherDetails, width), x, top)),
    ].filter(Boolean);
    if (!parts.length) return;
    // The box stays whole on one page. Details too long for that run on under it.
    const heightOf = (list) => list.reduce((sum, part) => sum + part(0, 0, true) + padY * 2, 0);
    const runOn = otherDetails && 12 + heightOf(parts) > limit() - margin - 40;
    if (runOn) parts.pop();
    const heading = accountRows.length || otherDetails ? 'Bank information' : 'Payment information';
    if (parts.length) {
      const height = heightOf(parts);
      ensure(12 + height);
      label(heading, L, y);
      y += 13;
      if (look.fill || look.line) {
        doc.lineWidth(0.7).roundedRect(L, y, CW, height, look.radius || 0);
        if (look.fill && look.line) doc.fillAndStroke(look.fill, look.line);
        else if (look.fill) doc.fill(look.fill);
        else doc.stroke(look.line);
      }
      if (look.edge) doc.rect(L, y, 3, height).fill(look.edge);
      if (look.rules) {
        rule(y, look.rules, 0.8);
        rule(y + height, look.rules, 0.8);
      }
      let at = y;
      parts.forEach((part, index) => {
        if (index) rule(at, look.line || '#d8dee7', 0.6, L + padX, R - padX);
        at += part(L + padX, at + padY) + padY * 2;
      });
      y += height + 14;
    }
    if (runOn) section(parts.length ? 'Other payment details' : heading, otherDetails);
  };
  if (design.showBank) bankInformation();

  // ---------- Terms and the closing line on the left, the signature on the right ----------
  const terms = design.showTerms ? content.terms : '';
  const signW = CW * 0.36;
  const signX = R - signW;
  const termsW = CW - signW - 24;
  const signH = design.showSignature ? 88 : 0;
  const termsLines = terms ? linesOf(terms, termsW) : [];
  const termsH = terms ? 12 + heightOfLines(termsLines) + 10 : 0;
  const closingH = design.closing ? measure(design.closing, { width: termsW }) + 4 : 0;
  const signature = () => {
    const top = y;
    write(`For ${business.legalName || business.name}`, signX, top, { font: F.semi, size: textSize, color: INK, width: signW, align: 'right' });
    const area = top + 14;
    if (assets.stamp) {
      const stamp = doc.openImage(assets.stamp);
      const scale = Math.min(56 / stamp.width, 56 / stamp.height);
      doc.image(stamp, signX + 4, area - 2, { width: stamp.width * scale, height: stamp.height * scale });
    }
    if (assets.signature) {
      const image = doc.openImage(assets.signature);
      const scale = Math.min(130 / image.width, 40 / image.height);
      const width = image.width * scale;
      doc.image(image, R - width, area + 4, { width, height: image.height * scale });
    }
    const lineY = top + 58;
    rule(lineY, MUTED, 0.6, signX + signW * 0.3, R);
    let sign = lineY + 5;
    if (design.signatoryName) sign += write(design.signatoryName, signX, sign, { font: F.semi, size: textSize, color: INK, width: signW, align: 'right' });
    write(design.signatoryTitle || 'Authorised signatory', signX, sign, { size: small, color: MUTED, width: signW, align: 'right' });
  };

  const pageRoom = limit() - margin - 40;
  if (termsH + closingH <= pageRoom) {
    // Side by side, on one page.
    const height = Math.max(termsH + closingH, signH);
    ensure(height);
    const top = y;
    if (terms) {
      label('Terms & conditions', L, top, termsW);
      drawLines(termsLines, L, top + 12);
    }
    if (design.closing) write(design.closing, L, top + termsH, { color: INK, width: termsW });
    if (signH) signature();
    y = top + height + 8;
  } else {
    // Terms too long to sit beside the signature: full width, running over pages, then the signature.
    section('Terms & conditions', terms);
    if (design.closing) {
      ensure(closingH + 6);
      y += write(design.closing, L, y, { color: INK }) + 10;
    }
    if (signH) {
      ensure(signH);
      signature();
      y += signH + 8;
    }
  }

  // ---------- Every page: footer, page numbers and the draft watermark ----------
  const pages = doc.bufferedPageRange();
  for (let index = 0; index < pages.count; index += 1) {
    doc.switchToPage(pages.start + index);
    const bottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // writing in the footer must not start a new page
    const footY = H - margin - 6;
    rule(footY - 6, LINE, 0.6);
    if (design.footerNote) write(design.footerNote, L, footY, { size: small - 0.4, color: MUTED, width: CW * 0.62 });
    const pageText = design.showPageNumbers ? `${content.numberText}  ·  Page ${index + 1} of ${pages.count}` : content.numberText;
    write(pageText, L + CW * 0.5, footY, { size: small - 0.4, color: MUTED, width: CW * 0.5, align: 'right' });
    if (watermark?.word) {
      doc.save();
      doc.rotate(-32, { origin: [W / 2, H / 2] });
      doc.font(F.bold).fontSize(104).fillColor(watermark.color || '#dc2626').fillOpacity(0.08);
      doc.text(watermark.word, 0, H / 2 - 62, { width: W, align: 'center', lineBreak: false });
      if (watermark.line) {
        doc.font(F.semi).fontSize(18).fillOpacity(0.16);
        doc.text(watermark.line, 0, H / 2 + 52, { width: W, align: 'center', lineBreak: false });
      }
      doc.restore();
      doc.fillOpacity(1);
    }
    doc.page.margins.bottom = bottomMargin;
  }

  doc.end();
  return finished;
}
