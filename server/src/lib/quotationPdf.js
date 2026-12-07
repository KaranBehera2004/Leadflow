import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { discountText, lineAmount, lineDiscount, round2, rupees } from './quote.js';
import { addressLines, longDate, rupeesInWords } from './words.js';

// Draws a quotation as a PDF (pdfkit, Inter font so ₹ prints) from a content object
// (lib/quotation.js quotationContent) and the business's design (Business.quotationSettings).
// Three layouts, all flat colours: modern (an accent band and filled table head), classic (ruled
// grid, grey head) and minimal (hairlines only). Every page gets the footer; drafts get a
// watermark across each page so they can't pass for an approved quotation.

const FONTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../assets/fonts');
const F = { regular: 'Inter', semi: 'Inter-SemiBold', bold: 'Inter-Bold' };
const INK = '#0f172a';
const TEXT = '#334155';
const MUTED = '#64748b';
const LINE = '#e2e8f0';
const HEX = /^#[0-9a-f]{6}$/i;

/** `hex` mixed with white: amount 0.9 is a pale tint of it. Flat colour, no gradient. */
function tint(hex, amount) {
  const value = parseInt(hex.slice(1), 16);
  const channel = (shift) => Math.round(((value >> shift) & 255) + (255 - ((value >> shift) & 255)) * amount);
  return `#${[16, 8, 0].map((shift) => channel(shift).toString(16).padStart(2, '0')).join('')}`;
}

const STYLES = {
  modern: (accent) => ({ band: true, title: accent, titleUpper: true, head: accent, headText: '#ffffff', zebra: tint(accent, 0.94), grid: false, rule: accent, total: accent, totalText: '#ffffff', label: accent }),
  classic: (accent) => ({ band: false, title: accent, titleUpper: false, head: '#f1f5f9', headText: INK, zebra: null, grid: true, rule: accent, total: '#f1f5f9', totalText: INK, label: INK }),
  minimal: (accent) => ({ band: false, title: INK, titleUpper: false, head: null, headText: MUTED, zebra: null, grid: false, rule: '#cbd5e1', total: null, totalText: accent, label: MUTED }),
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
  const style = (STYLES[design.template] || STYLES.modern)(accent);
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

  const measure = (text, { font = F.regular, size = base, width = CW, lineGap = 1.6 } = {}) => {
    doc.font(font).fontSize(size);
    return doc.heightOfString(String(text ?? ''), { width, lineGap });
  };
  const write = (text, x, top, { font = F.regular, size = base, color = TEXT, width = CW, align = 'left', lineGap = 1.6, spacing = 0 } = {}) => {
    doc.font(font).fontSize(size).fillColor(color);
    doc.text(String(text ?? ''), x, top, { width, align, lineGap, characterSpacing: spacing, lineBreak: true });
    return measure(text, { font, size, width, lineGap });
  };
  const label = (text, x, top, width = CW) => write(String(text).toUpperCase(), x, top, { font: F.semi, size: small - 0.4, color: style.label, width, spacing: 0.7 });
  const rule = (top, color = LINE, weight = 0.6, from = L, to = R) => {
    doc.moveTo(from, top).lineTo(to, top).lineWidth(weight).strokeColor(color).stroke();
  };

  const decoratePage = () => {
    if (style.band) doc.rect(0, 0, W, 7).fill(accent);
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

  // ---------- Header: logo and business on the left, the title and its numbers on the right ----------
  const leftW = CW * 0.56;
  const rightW = CW * 0.4;
  const rightX = R - rightW;
  let left = y + (style.band ? 4 : 0);
  if (assets.logo) {
    const image = doc.openImage(assets.logo);
    const maxH = { small: 34, medium: 50, large: 68 }[design.logoSize] || 50;
    const scale = Math.min((leftW * 0.75) / image.width, maxH / image.height);
    doc.image(image, L, left, { width: image.width * scale, height: image.height * scale });
    left += image.height * scale + 10;
  }
  const business = content.business;
  if (design.showBusinessName || !assets.logo) left += write(business.name, L, left, { font: F.bold, size: 14, color: INK, width: leftW }) + 2;
  if (business.legalName && business.legalName !== business.name) left += write(business.legalName, L, left, { size: small, color: MUTED, width: leftW }) + 2;
  if (design.showAddress) for (const line of addressLines(business.address)) left += write(line, L, left, { size: small, width: leftW });
  const contact = [business.phone, business.email, business.website].filter(Boolean).join('   ·   ');
  if (design.showContact && contact) left += write(contact, L, left, { size: small, width: leftW });
  if (design.showGstin && business.gstin) left += write(`GSTIN  ${business.gstin}`, L, left, { font: F.semi, size: small, color: INK, width: leftW });

  let right = y + (style.band ? 4 : 0);
  const title = style.titleUpper ? design.title.toUpperCase() : design.title;
  right += write(title, rightX, right, { font: F.bold, size: 22, color: style.title, width: rightW, align: 'right', spacing: style.titleUpper ? 1.2 : 0 }) + 8;
  const numberLabel = design.title.length <= 14 ? `${design.title} no.` : 'Number';
  const meta = [[numberLabel, content.numberText], ['Date', longDate(content.date)], ['Valid till', longDate(content.validUntil)], ['Prepared by', content.preparedBy]].filter(([, value]) => value);
  for (const [name, value] of meta) {
    write(name, rightX, right, { size: small, color: MUTED, width: rightW * 0.45 });
    const height = write(value, rightX + rightW * 0.45, right, { font: F.semi, size: small + 0.4, color: INK, width: rightW * 0.55, align: 'right' });
    right += Math.max(height, 12) + 3;
  }
  y = Math.max(left, right) + 10;
  rule(y, style.rule, design.template === 'minimal' ? 0.6 : 1.4);
  y += 14;

  // ---------- Who it's for, and what it's about ----------
  const customer = content.customer;
  const partyW = CW * 0.56;
  const sideX = L + CW * 0.62;
  const sideW = CW * 0.38;
  let party = y;
  party += label(design.customerHeading || 'Quotation for', L, party, partyW) + 4;
  party += write(customer.legalName || customer.name, L, party, { font: F.bold, size: base + 1.6, color: INK, width: partyW }) + 2;
  if (customer.tradeName && customer.tradeName !== (customer.legalName || customer.name)) party += write(`Trade name: ${customer.tradeName}`, L, party, { size: small, color: MUTED, width: partyW });
  if (design.showAttention && customer.contactName) {
    party += write(`Kind attention: ${customer.contactName}${customer.designation ? `, ${customer.designation}` : ''}`, L, party, { size: small, color: TEXT, width: partyW });
  }
  for (const line of addressLines(customer.address)) party += write(line, L, party, { size: small, width: partyW });
  const reach = [customer.phone, customer.email].filter(Boolean).join('   ·   ');
  if (reach) party += write(reach, L, party, { size: small, width: partyW });
  if (design.showCustomerGstin && customer.gstin) party += write(`GSTIN  ${customer.gstin}`, L, party, { font: F.semi, size: small, color: INK, width: partyW });

  let side = y;
  if (design.showSubject && content.subject) {
    side += label('Subject', sideX, side, sideW) + 4;
    side += write(content.subject, sideX, side, { font: F.semi, size: base, color: INK, width: sideW }) + 8;
  }
  if (customer.address?.state) {
    side += label('Place of supply', sideX, side, sideW) + 4;
    side += write(customer.address.state, sideX, side, { size: base, color: INK, width: sideW }) + 8;
  }
  y = Math.max(party, side) + 10;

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
  const bank = design.showBank ? content.bankDetails : '';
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
      if (style.head) doc.rect(L, y, CW, headH).fill(style.head);
      for (const col of cols) {
        write(col.label, col.x + padX, y + (headH - small) / 2 - 1, { font: F.semi, size: small, color: style.headText, width: col.width - padX * 2, align: col.align, lineGap: 0 });
      }
      if (!style.head) rule(y + headH, INK, 0.8);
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
        rate: onRequest ? 'On request' : rupees(item.price),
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

    // ---------- Totals; the amount in words and the bank details beside them ----------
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
    const bankH = bank ? 12 + measure(bank, { size: small + 0.4, width: asideW }) : 0;
    const asideH = wordsH + (wordsH && bankH ? 10 : 0) + bankH;
    ensure(Math.max(totals.length * lineH + totalH + 6, asideH));
    let aside = y;
    if (words) {
      label('Amount in words', L, aside, asideW);
      write(words, L, aside + 12, { font: F.semi, size: base, color: INK, width: asideW });
      aside += wordsH + 10;
    }
    if (bank) {
      label('Bank details', L, aside, asideW);
      write(bank, L, aside + 12, { size: small + 0.4, color: TEXT, width: asideW });
    }
    let row = y;
    for (const [name, amount, less] of totals) {
      write(name, boxX + 8, row + 3, { size: base, color: TEXT, width: boxW * 0.6 });
      write(less ? `− ${rupees(amount)}` : rupees(amount) || '₹0', boxX + boxW * 0.4, row + 3, { font: F.semi, size: base, color: INK, width: boxW * 0.6 - 8, align: 'right' });
      row += lineH;
    }
    row += 3;
    if (style.total) doc.rect(boxX, row, boxW, totalH).fill(style.total);
    else rule(row, INK, 0.8, boxX, R);
    write('Total', boxX + 8, row + (totalH - (base + 2)) / 2 - 1, { font: F.bold, size: base + 1.5, color: style.totalText, width: boxW * 0.5 });
    write(rupees(quote.total) || '₹0', boxX + boxW * 0.3, row + (totalH - (base + 2)) / 2 - 1, { font: F.bold, size: base + 1.5, color: style.totalText, width: boxW * 0.7 - 8, align: 'right' });
    y = Math.max(row + totalH, y + asideH) + 16;
  } else {
    const text = `Estimated value: ${rupees(content.estimatedValue) || '₹0'} (before GST).`;
    ensure(measure(text) + 10);
    y += write(text, L, y, { font: F.semi, color: INK }) + 16;
  }

  // ---------- Notes, paragraph by paragraph so long ones run onto the next page ----------
  const textSize = small + 0.4;
  const section = (heading, text, width = CW) => {
    if (!String(text || '').trim()) return;
    const lines = String(text).split(/\r?\n/);
    ensure(16 + measure(lines[0] || ' ', { size: textSize, width }));
    label(heading, L, y, width);
    y += 12;
    for (const line of lines) {
      const height = measure(line || ' ', { size: textSize, width });
      ensure(height);
      write(line || ' ', L, y, { size: textSize, color: TEXT, width });
      y += height + 1;
    }
    y += 9;
  };
  section('Notes', content.notes);
  // Without lines there are no totals to sit beside, so the bank details come here.
  if (!content.items.length) section('Bank details', bank);

  // ---------- Terms and the closing line on the left, the signature on the right ----------
  const terms = design.showTerms ? content.terms : '';
  const signW = CW * 0.36;
  const signX = R - signW;
  const termsW = CW - signW - 24;
  const signH = design.showSignature ? 88 : 0;
  const termsH = terms ? 12 + measure(terms, { size: textSize, width: termsW }) + 10 : 0;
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
      write(terms, L, top + 12, { size: textSize, color: TEXT, width: termsW });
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
