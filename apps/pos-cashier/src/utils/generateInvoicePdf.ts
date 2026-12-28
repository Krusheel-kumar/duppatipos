import { jsPDF } from 'jspdf';
import type { DigitalBillData } from '../components/DigitalBillView';

async function loadImageAsDataUrl(src: string): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (!src || typeof document === 'undefined') return null;
  if (src.startsWith('data:image/')) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ dataUrl: src, width: img.naturalWidth || 120, height: img.naturalHeight || 40 });
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 240;
        canvas.height = img.naturalHeight || 80;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0);
        resolve({ dataUrl: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function formatInr(amount: number): string {
  return `Rs. ${Number(amount || 0).toFixed(2)}`;
}

export async function downloadDigitalBillPdf(
  bill: DigitalBillData,
  dateFormatted: string,
  timeFormatted: string,
  qrDataUrl?: string
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = 16;

  // Top luxury accent bar
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 4, 'F');
  doc.setFillColor(16, 185, 129);
  doc.rect(0, 4, pageWidth, 1.5, 'F');

  // Store Logo (if available)
  const logoSrc = bill.storeLogoUrl || './krunnex-pos-logo.png';
  const loadedLogo = await loadImageAsDataUrl(logoSrc);
  if (loadedLogo) {
    const maxW = 38;
    const maxH = 14;
    const ratio = Math.min(maxW / loadedLogo.width, maxH / loadedLogo.height);
    const drawW = loadedLogo.width * ratio;
    const drawH = loadedLogo.height * ratio;
    doc.addImage(loadedLogo.dataUrl, 'PNG', (pageWidth - drawW) / 2, y, drawW, drawH);
    y += drawH + 4;
  }

  // Store Name & Address
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text((bill.storeName || 'DUPPATI').toUpperCase(), pageWidth / 2, y, { align: 'center' });
  y += 5.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  if (bill.storeAddress) {
    const addrLines = doc.splitTextToSize(bill.storeAddress, contentWidth - 20);
    doc.text(addrLines, pageWidth / 2, y, { align: 'center' });
    y += addrLines.length * 4;
  }
  const contactParts = [
    bill.storePhone ? `Ph: ${bill.storePhone}` : '',
    bill.storeGstin ? `GSTIN: ${bill.storeGstin}` : '',
  ].filter(Boolean);
  if (contactParts.length > 0) {
    doc.text(contactParts.join('  |  '), pageWidth / 2, y, { align: 'center' });
    y += 5;
  }

  // Tax Invoice Title Pill
  y += 2;
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(margin, y, contentWidth, 8, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(bill.receiptTitle || 'TAX INVOICE & E-BILL', pageWidth / 2, y + 5.5, { align: 'center' });
  y += 13;

  // Invoice & Customer Metadata Box
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, contentWidth, 22, 2, 2, 'FD');

  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.text('INVOICE NO', margin + 4, y + 5.5);
  doc.text('DATE & TIME', margin + 4, y + 14.5);
  doc.text('BILLED TO', margin + contentWidth / 2 + 4, y + 5.5);
  doc.text('PAYMENT MODE', margin + contentWidth / 2 + 4, y + 14.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(bill.invoiceNumber, margin + 4, y + 10);
  doc.text(`${dateFormatted}, ${timeFormatted}`, margin + 4, y + 19);
  const custText = [bill.customerName || 'Walk-in Guest', bill.customerPhone ? `(${bill.customerPhone})` : '']
    .filter(Boolean)
    .join(' ');
  doc.text(custText.slice(0, 34), margin + contentWidth / 2 + 4, y + 10);
  doc.text(`${bill.paymentMode || 'PAID'} • PAID`, margin + contentWidth / 2 + 4, y + 19);
  y += 28;

  // Items Table Header
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, contentWidth, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text('#', margin + 3, y + 5.5);
  doc.text('ITEM DESCRIPTION', margin + 10, y + 5.5);
  doc.text('QTY', margin + 114, y + 5.5, { align: 'right' });
  doc.text('RATE', margin + 142, y + 5.5, { align: 'right' });
  doc.text('AMOUNT', margin + contentWidth - 3, y + 5.5, { align: 'right' });
  y += 11;

  // Item Rows
  doc.setFontSize(9);
  bill.items.forEach((item, idx) => {
    if (y > 250) {
      doc.addPage();
      y = 20;
    }
    const title = item.name || 'Item';
    const subParts = [item.variantName, item.hsnCode ? `HSN: ${item.hsnCode}` : ''].filter(Boolean).join(' • ');

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(String(idx + 1), margin + 3, y);
    const wrappedName = doc.splitTextToSize(title, 92);
    doc.text(wrappedName, margin + 10, y);

    doc.setFont('helvetica', 'normal');
    doc.text(String(item.quantity), margin + 114, y, { align: 'right' });
    doc.text(formatInr(item.unitPrice || item.lineTotal / Math.max(1, item.quantity)), margin + 142, y, {
      align: 'right',
    });
    doc.setFont('helvetica', 'bold');
    doc.text(formatInr(item.lineTotal), margin + contentWidth - 3, y, { align: 'right' });

    y += wrappedName.length * 4.2;
    if (subParts) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(100, 116, 139);
      doc.text(subParts.slice(0, 62), margin + 10, y);
      y += 4;
      doc.setFontSize(9);
    }

    doc.setDrawColor(241, 245, 249);
    doc.line(margin, y + 1, margin + contentWidth, y + 1);
    y += 5;
  });

  // Totals Summary Box
  y += 2;
  const summaryX = margin + contentWidth - 78;
  const summaryW = 78;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);

  doc.text('Subtotal (Taxable):', summaryX, y);
  doc.text(formatInr(bill.subtotal), summaryX + summaryW, y, { align: 'right' });
  y += 5.5;

  const cgst = bill.taxAmount / 2;
  const sgst = bill.taxAmount - cgst;
  doc.text('CGST:', summaryX, y);
  doc.text(formatInr(cgst), summaryX + summaryW, y, { align: 'right' });
  y += 5;
  doc.text('SGST:', summaryX, y);
  doc.text(formatInr(sgst), summaryX + summaryW, y, { align: 'right' });
  y += 5.5;

  if (bill.discountAmount > 0) {
    doc.setTextColor(5, 150, 105);
    doc.text('Discount / Savings:', summaryX, y);
    doc.text(`-${formatInr(bill.discountAmount)}`, summaryX + summaryW, y, { align: 'right' });
    y += 6;
  }

  // Grand Total Banner
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(summaryX - 4, y, summaryW + 4, 10, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(255, 255, 255);
  doc.text('TOTAL PAID', summaryX, y + 6.7);
  doc.text(formatInr(bill.totalAmount), summaryX + summaryW - 2, y + 6.7, { align: 'right' });

  // Optional QR verification on bottom left
  if (qrDataUrl && qrDataUrl.startsWith('data:image/')) {
    doc.addImage(qrDataUrl, 'PNG', margin, y - 12, 22, 22);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Scan to verify bill', margin + 11, y + 13, { align: 'center' });
  }

  y += 22;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, margin + contentWidth, y);
  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    bill.receiptFooter || '7 Days Return / Size Exchange with Digital Bill. Thank you for shopping with us!',
    pageWidth / 2,
    y,
    { align: 'center' }
  );
  y += 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text('This is an electronically generated tax invoice.', pageWidth / 2, y, { align: 'center' });

  const safeStore = (bill.storeName || 'DUPPATI').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '');
  doc.save(`${safeStore}-${bill.invoiceNumber}.pdf`);
}
