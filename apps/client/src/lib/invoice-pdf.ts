import { jsPDF } from 'jspdf';

export type InvoiceTemplateId = 'classic' | 'modern' | 'minimal' | 'bold' | 'elegant';
export type InvoiceBusiness = {
  businessName: string; logoUrl: string | null; contactEmail: string | null; phone: string | null; address: string | null;
  currency: string; bankName?: string | null; accountNumber?: string | null; showBusinessName: boolean; showLogo: boolean; showWatermark?: boolean;
};
export type InvoiceDocument = {
  invoiceNumber: string; clientName: string; clientEmail: string | null; clientAddress: string | null;
  issueDate: string; dueDate: string | null; currency: string;
  items: Array<{ name: string; quantity: number; unitPrice: number; lineTotal: number; details?: Array<{ name: string; description: string | null }> }>;
  subtotal: number; taxPercentage: number; taxAmount: number; total: number; notes: string | null;
  paymentMethod: string | null; paymentDetails: string | null;
  businessSnapshot: InvoiceBusiness; template: InvoiceTemplateId;
};

const colors: Record<InvoiceTemplateId, [number, number, number]> = {
  classic: [168, 132, 23], modern: [28, 82, 116], minimal: [74, 78, 82], bold: [122, 47, 58], elegant: [88, 67, 106],
};
const formatMoney = (amount: number, currency: string) => `${currency} ${new Intl.NumberFormat('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)}`;
const formatDate = (date: string) => new Date(`${date.slice(0, 10)}T00:00:00`).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
const compareRateSections = (left: string, right: string) => {
  const rank = (name: string) => /^packages?$/i.test(name) ? 0 : /^add[\s-]?ons?$/i.test(name) ? 1 : 2;
  return rank(left) - rank(right) || left.localeCompare(right);
};

async function fetchImageData(url: string, opacity = 1) {
  // Cloudinary may return auto-selected formats such as WebP. Ask for PNG, then
  // normalize the downloaded bytes so jsPDF always receives a real PNG image.
  const imageUrl = url.includes('/upload/') ? url.replace('/upload/', '/upload/f_png,q_auto/') : url;
  const response = await fetch(imageUrl, { mode: 'cors', credentials: 'omit' });
  if (!response.ok) throw new Error('Could not load business logo.');
  const blob = await response.blob();
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(blob); }
  catch { throw new Error(`Business logo could not be decoded (${blob.type || 'unknown image type'}).`); }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not prepare the business logo for the PDF.');
    context.globalAlpha = opacity;
    context.drawImage(bitmap, 0, 0);
    return canvas.toDataURL('image/png');
  } finally { bitmap.close(); }
}

function decorate(doc: jsPDF, template: InvoiceTemplateId, title: string) {
  const color = colors[template];
  if (template === 'modern' || template === 'bold') {
    doc.setFillColor(...color);
    doc.rect(0, 0, 210, 13, 'F');
  } else {
    doc.setDrawColor(...color);
    doc.setLineWidth(template === 'elegant' ? 0.8 : 1.3);
    doc.line(15, 14, 195, 14);
  }
  doc.setTextColor(...color);
  doc.setFont(template === 'elegant' ? 'times' : 'helvetica', 'bold');
  doc.setFontSize(22);
  doc.text(title, 15, template === 'modern' || template === 'bold' ? 30 : 27);
  doc.setTextColor(35, 35, 35);
}

function addLogoWatermark(doc: jsPDF, watermarkData: string | null) {
  if (watermarkData) doc.addImage(watermarkData, 'PNG', 47.5, 92, 115, 115, undefined, 'FAST');
}

async function addBusinessBlock(doc: jsPDF, business: InvoiceBusiness, y: number, logoData: string | null) {
  if (business.showLogo && logoData) {
    const image = doc.getImageProperties(logoData);
    const maxWidth = 48;
    const maxHeight = 30;
    const scale = Math.min(maxWidth / image.width, maxHeight / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    doc.addImage(logoData, 'PNG', 195 - width, y - 11 + (maxHeight - height) / 2, width, height, undefined, 'FAST');
  }
  if (business.showBusinessName) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text(business.businessName, 15, y);
  }
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(90, 90, 90);
  const details = [business.contactEmail, business.phone, business.address].filter(Boolean) as string[];
  details.forEach((line, index) => doc.text(doc.splitTextToSize(line, 125), 15, y + 6 + index * 4.5));
  doc.setTextColor(35, 35, 35);
  return y + 12 + details.length * 4.5;
}

async function buildInvoicePdf(invoice: InvoiceDocument) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const color = colors[invoice.template];
  let logoData: string | null = null;
  let watermarkData: string | null = null;
  if (invoice.businessSnapshot.logoUrl && (invoice.businessSnapshot.showLogo || invoice.businessSnapshot.showWatermark)) {
    try {
      logoData = await fetchImageData(invoice.businessSnapshot.logoUrl);
      if (invoice.businessSnapshot.showWatermark) watermarkData = await fetchImageData(invoice.businessSnapshot.logoUrl, 0.055);
    } catch (error) { console.warn('Invoice PDF could not load the business logo.', error); }
  }
  decorate(doc, invoice.template, 'INVOICE');
  addLogoWatermark(doc, watermarkData);
  let y = await addBusinessBlock(doc, invoice.businessSnapshot, invoice.template === 'modern' || invoice.template === 'bold' ? 43 : 39, logoData);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(invoice.invoiceNumber, 195, 30, { align: 'right' });
  y += 5;
  doc.setFillColor(245, 245, 242); doc.roundedRect(15, y, 180, 27, invoice.template === 'minimal' ? 0 : 2, 2, 'F');
  doc.setFontSize(8); doc.setTextColor(110, 110, 110); doc.text('BILL TO', 20, y + 7);
  doc.setFontSize(11); doc.setTextColor(30, 30, 30); doc.setFont('helvetica', 'bold'); doc.text(invoice.clientName, 20, y + 13);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
  const billTo = [invoice.clientEmail, invoice.clientAddress].filter(Boolean) as string[];
  billTo.forEach((line, index) => doc.text(doc.splitTextToSize(line, 95), 20, y + 18 + index * 4));
  doc.setTextColor(110, 110, 110); doc.text('ISSUED', 145, y + 8); doc.text('DUE', 145, y + 18);
  doc.setTextColor(35, 35, 35); doc.text(formatDate(invoice.issueDate), 195, y + 8, { align: 'right' });
  doc.text(invoice.dueDate ? formatDate(invoice.dueDate) : 'On receipt', 195, y + 18, { align: 'right' });
  y += 38;

  const drawInvoiceTableHeading = () => {
    doc.setFillColor(...color); doc.rect(15, y, 180, 9, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
    doc.text('SERVICE', 19, y + 6); doc.text('QTY', 123, y + 6, { align: 'right' });
    doc.text('RATE', 157, y + 6, { align: 'right' }); doc.text('AMOUNT', 191, y + 6, { align: 'right' });
    y += 9;
    doc.setTextColor(35, 35, 35); doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  };
  drawInvoiceTableHeading();
  for (const [index, item] of invoice.items.entries()) {
    if (y + 12 > 270) { doc.addPage(); addLogoWatermark(doc, watermarkData); y = 20; drawInvoiceTableHeading(); }
    if (index % 2 === 1) { doc.setFillColor(248, 248, 246); doc.rect(15, y, 180, 11, 'F'); }
    doc.setFont('helvetica', 'bold'); doc.text(doc.splitTextToSize(item.name, 93)[0], 19, y + 7);
    doc.setFont('helvetica', 'normal');
    doc.text(String(item.quantity), 123, y + 7, { align: 'right' });
    doc.text(formatMoney(item.unitPrice, invoice.currency), 157, y + 7, { align: 'right' });
    doc.text(formatMoney(item.lineTotal, invoice.currency), 191, y + 7, { align: 'right' });
    y += 11;
    for (const detail of item.details ?? []) {
      const detailText = `• ${detail.name}${detail.description ? ` — ${detail.description}` : ''}`;
      const detailLines = doc.splitTextToSize(detailText, 92) as string[];
      for (const detailLine of detailLines) {
        if (y + 5 > 278) { doc.addPage(); addLogoWatermark(doc, watermarkData); y = 20; drawInvoiceTableHeading(); doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.text(`${item.name} (continued)`, 19, y + 6); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); y += 10; }
        doc.setTextColor(100, 100, 100); doc.setFontSize(8); doc.text(detailLine, 23, y + 4); doc.setTextColor(35, 35, 35); y += 4.5;
      }
    }
    doc.setFontSize(9);
  }
  y += 7;
  doc.setDrawColor(220, 220, 216); doc.line(115, y, 195, y); y += 8;
  doc.setFontSize(9); doc.text('Subtotal', 120, y); doc.text(formatMoney(invoice.subtotal, invoice.currency), 195, y, { align: 'right' }); y += 7;
  if (invoice.taxPercentage > 0) {
    doc.text(`Tax (${invoice.taxPercentage}%)`, 120, y); doc.text(formatMoney(invoice.taxAmount, invoice.currency), 195, y, { align: 'right' }); y += 8;
  }
  doc.setDrawColor(...color); doc.setLineWidth(0.6); doc.line(115, y, 195, y); y += 9;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text('TOTAL', 120, y);
  doc.setTextColor(...color); doc.text(formatMoney(invoice.total, invoice.currency), 195, y, { align: 'right' });
  doc.setTextColor(35, 35, 35); y += 15;
  const paymentLines = invoice.paymentDetails ? doc.splitTextToSize(invoice.paymentDetails, 170) as string[] : [];
  if (invoice.paymentMethod || invoice.notes) {
    if (y + (paymentLines.length + 5) * 5 > 278) { doc.addPage(); y = 20; }
    if (invoice.paymentMethod) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text(`Payment method: ${invoice.paymentMethod.replaceAll('_', ' ')}`, 15, y); y += 6;
      if (paymentLines.length) { doc.setFont('helvetica', 'normal'); doc.text(paymentLines, 15, y); y += paymentLines.length * 4.5 + 4; }
    }
    if (invoice.notes) { doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text('Notes', 15, y); doc.setFont('helvetica', 'normal'); doc.text(doc.splitTextToSize(invoice.notes, 175), 15, y + 6); }
  }
  return doc;
}

export async function downloadInvoicePdf(invoice: InvoiceDocument, fileName?: string) {
  const doc = await buildInvoicePdf(invoice);
  const safeName = (fileName ?? invoice.invoiceNumber)
    .replace(/\.pdf$/i, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 120) || invoice.invoiceNumber;
  doc.save(`${safeName}.pdf`);
}

export async function invoicePdfBase64(invoice: InvoiceDocument) {
  const doc = await buildInvoicePdf(invoice);
  return doc.output('datauristring').split(',')[1] ?? '';
}

export async function downloadRateCardPdf(business: InvoiceBusiness, services: Array<{ sectionName?: string; name: string; description: string | null; unitPrice: number; pricingMode?: 'bundle' | 'items'; subItems?: Array<{ name: string; description: string | null; unitPrice: number }> }>, template: InvoiceTemplateId, fileName?: string) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const color = colors[template];
  decorate(doc, template, 'RATE CARD');
  let logoData: string | null = null;
  if (business.showLogo && business.logoUrl) {
    try { logoData = await fetchImageData(business.logoUrl); }
    catch (error) { console.warn('Rate card PDF could not load the business logo.', error); }
  }
  let y = await addBusinessBlock(doc, business, template === 'modern' || template === 'bold' ? 43 : 39, logoData);
  y += 8;
  const drawTableHeading = (top: number) => {
    doc.setFillColor(...color); doc.rect(15, top, 180, 9, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
    doc.text('DESCRIPTION', 19, top + 6); doc.text('PRICE', 191, top + 6, { align: 'right' });
    doc.setTextColor(35, 35, 35);
  };
  const drawSectionHeading = (title: string) => {
    doc.setFillColor(239, 237, 231); doc.rect(15, y, 180, 9, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(title, 19, y + 6.2);
    y += 12;
  };
  const newPage = () => {
    doc.addPage();
    doc.setDrawColor(...color); doc.setLineWidth(0.8); doc.line(15, 14, 195, 14);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...color); doc.text('RATE CARD', 15, 23);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(95, 95, 95);
    doc.text(doc.splitTextToSize(business.businessName, 120), 195, 22, { align: 'right' });
    doc.setTextColor(35, 35, 35); drawTableHeading(29); y = 38;
  };
  drawTableHeading(y); y += 13;
  const grouped = new Map<string, typeof services>();
  for (const service of services) {
    const section = service.sectionName?.trim() || 'Services';
    const rows = grouped.get(section) ?? [];
    rows.push(service); grouped.set(section, rows);
  }
  for (const [sectionName, rows] of [...grouped].sort(([left], [right]) => compareRateSections(left, right))) {
    if (y + 13 > 277) newPage();
    drawSectionHeading(sectionName);
    for (const service of rows) {
      const nameLines = doc.splitTextToSize(service.name, 128) as string[];
      const descriptionLines = (service.description ?? '').split(/\r?\n/).filter((line) => line.trim()).flatMap((line) => {
        const nested = /^\s{2,}/.test(line);
        const text = line.trim().replace(/^[-•]\s*/, '');
        return (doc.splitTextToSize(`${nested ? '   -' : '-'} ${text}`, nested ? 117 : 123) as string[]).map((part) => ({ text: part, nested, price: undefined as string | undefined }));
      });
      const subItemLines = (service.subItems ?? []).flatMap((item) => {
        const text = `- ${item.name}${item.description ? `: ${item.description}` : ''}`;
        return (doc.splitTextToSize(text, service.pricingMode === 'items' ? 117 : 165) as string[]).map((part, index) => ({
          text: part, nested: true, price: service.pricingMode === 'items' && index === 0 ? formatMoney(item.unitPrice, business.currency) : undefined,
        }));
      });
      const detailLines = [...descriptionLines, ...subItemLines];
      const rowHeight = Math.max(10, 5 + nameLines.length * 4.5 + detailLines.length * 4.2);
      if (y + rowHeight > 277) { newPage(); drawSectionHeading(sectionName); }
      if (Math.floor(y) % 2 === 0) { doc.setFillColor(250, 250, 248); doc.rect(15, y - 2, 180, rowHeight, 'F'); }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text(nameLines, 19, y + 3);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text(service.pricingMode === 'items' ? 'Item pricing' : formatMoney(service.unitPrice, business.currency), 191, y + 3, { align: 'right' });
      let detailY = y + 4 + nameLines.length * 4.5;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
      for (const detail of detailLines) {
        doc.text(detail.text, detail.nested ? 26 : 21, detailY);
        if (detail.price) { doc.setFont('helvetica', 'bold'); doc.text(detail.price, 191, detailY, { align: 'right' }); doc.setFont('helvetica', 'normal'); }
        detailY += 4.2;
      }
      y += rowHeight + 2;
    }
    y += 3;
  }
  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(115, 115, 115);
    doc.text(`${page} / ${totalPages}`, 195, 287, { align: 'right' });
  }
  const safeName = (fileName ?? `${business.businessName.trim().replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-rate-card`)
    .replace(/\.pdf$/i, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 120) || 'rate-card';
  doc.save(`${safeName}.pdf`);
}
